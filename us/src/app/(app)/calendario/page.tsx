'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { defaultMonth, photoForDate, type CalendarDayPhoto, type CalendarPlan } from '@/lib/calendario/plans'
import CalendarGrid from './CalendarGrid'
import DayPanel from './DayPanel'

export default function CalendarioPage() {
  const spaceId = useSpaceId()
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [plans, setPlans] = useState<CalendarPlan[]>([])
  const [photos, setPhotos] = useState<CalendarDayPhoto[]>([])
  const [loading, setLoading] = useState(true)
  const [viewedMonth, setViewedMonth] = useState<string>(() => defaultMonth())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const [{ data: plansData }, { data: photosData }] = await Promise.all([
      supabase
        .from('calendar_plans')
        .select('id, space_id, date, end_date, title, time, owner, created_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
      supabase
        .from('calendar_day_photos')
        .select('id, space_id, date, storage_path, uploaded_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setPlans((plansData as CalendarPlan[]) ?? [])
    setPhotos((photosData as CalendarDayPhoto[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  if (loading || currentUserId === null) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  return (
    <main className="pb-4">
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Calendario</h1>

      <CalendarGrid
        viewedMonth={viewedMonth}
        onMonthChange={setViewedMonth}
        plans={plans}
        photos={photos}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
      />

      {selectedDate && (
        <div className="px-3">
          <DayPanel
            key={selectedDate}
            spaceId={spaceId}
            date={selectedDate}
            currentUserId={currentUserId}
            plans={plans}
            photo={photoForDate(photos, selectedDate)}
            onPlansChanged={load}
            onPhotoChanged={load}
            onClose={() => setSelectedDate(null)}
          />
        </div>
      )}
    </main>
  )
}
