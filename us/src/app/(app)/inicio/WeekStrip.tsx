'use client'

import { weekDays, shiftWeek, weekStartLocal, announcementsOnDate, type PostRow } from '@/lib/tablon/posts'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

function weekRangeLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split('-').map(Number)
  const start = new Date(y, m - 1, d)
  const end = new Date(y, m - 1, d + 6)
  const endLabel = end.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
  if (sameMonth) return `${start.getDate()} – ${endLabel}`
  const startLabel = start.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  return `${startLabel} – ${endLabel}`
}

function dayHeading(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

export default function WeekStrip({
  posts,
  weekStart,
  onWeekChange,
  selectedDate,
  onSelectDate,
  nameFor,
}: {
  posts: PostRow[]
  weekStart: string
  onWeekChange: (weekStart: string) => void
  selectedDate: string | null
  onSelectDate: (date: string | null) => void
  nameFor: (userId: string) => string
}) {
  const days = weekDays(weekStart, posts)
  const nextWeek = shiftWeek(weekStart, 1)
  const canGoNext = nextWeek <= weekStartLocal()
  const dayPosts = selectedDate ? announcementsOnDate(posts, selectedDate) : []

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => onWeekChange(shiftWeek(weekStart, -1))}
          aria-label="Semana anterior"
          className="px-2 text-lg"
        >
          ‹
        </button>
        <h2 className="text-sm font-semibold capitalize">{weekRangeLabel(weekStart)}</h2>
        <button
          type="button"
          onClick={() => onWeekChange(nextWeek)}
          disabled={!canGoNext}
          aria-label="Semana siguiente"
          className="px-2 text-lg disabled:opacity-30"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs text-gray-500 dark:text-gray-400">
        {WEEKDAY_LABELS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {days.map((day) => (
          <button
            key={day.date}
            type="button"
            onClick={() => onSelectDate(selectedDate === day.date ? null : day.date)}
            className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 ${
              day.isToday ? 'ring-2 ring-blue-500' : ''
            } ${day.date === selectedDate ? 'bg-blue-100 !text-gray-900' : ''}`}
          >
            <span>{day.label}</span>
            <span className={`h-1 w-1 rounded-full ${day.hasAnnouncement ? 'bg-blue-600' : 'bg-transparent'}`} />
          </button>
        ))}
      </div>

      {selectedDate && (
        <section className="rounded-xl bg-gray-100 p-3 text-gray-900">
          <h3 className="text-sm font-semibold capitalize">{dayHeading(selectedDate)}</h3>
          {dayPosts.length === 0 && <p className="mt-1 text-sm text-gray-500">No hubo anuncios ese día.</p>}
          <ul className="mt-1 flex flex-col gap-2">
            {dayPosts.map((p) => (
              <li key={p.id} className="text-sm">
                <p>{p.body}</p>
                <p className="text-xs text-gray-600">
                  {nameFor(p.created_by)} · {timeLabel(p.created_at)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
