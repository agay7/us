'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  plansForDate,
  formatTime,
  OWNER_COLOR,
  OWNER_LABEL,
  type CalendarPlan,
  type CalendarDayPhoto,
  type PlanOwner,
} from '@/lib/calendario/plans'
import DayPhoto from './DayPhoto'

const OWNERS: PlanOwner[] = ['olaia', 'alberto', 'comun']

function PlanForm({
  initialTitle = '',
  initialTime = '',
  initialOwner = 'comun',
  initialEndDate = '',
  minDate,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  initialTitle?: string
  initialTime?: string
  initialOwner?: PlanOwner
  initialEndDate?: string
  minDate: string
  busy: boolean
  error: string | null
  onSubmit: (title: string, time: string | null, owner: PlanOwner, endDate: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initialTitle)
  const [time, setTime] = useState(initialTime)
  const [owner, setOwner] = useState<PlanOwner>(initialOwner)
  const [endDate, setEndDate] = useState(initialEndDate)
  const valid = title.trim().length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit(title.trim(), time === '' ? null : time, owner, endDate === '' ? minDate : endDate)
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <label htmlFor="plan-title" className="sr-only">
        Título
      </label>
      <input
        id="plan-title"
        value={title}
        maxLength={80}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="¿Qué plan es?"
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />

      <div className="flex gap-2">
        {OWNERS.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOwner(o)}
            aria-pressed={owner === o}
            style={
              owner === o
                ? { backgroundColor: OWNER_COLOR[o], borderColor: OWNER_COLOR[o], color: 'white' }
                : { borderColor: OWNER_COLOR[o], color: OWNER_COLOR[o] }
            }
            className="flex-1 rounded border px-2 py-1 text-xs font-semibold"
          >
            {OWNER_LABEL[o]}
          </button>
        ))}
      </div>

      <label htmlFor="plan-time" className="sr-only">
        Hora (opcional)
      </label>
      <input
        id="plan-time"
        type="time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />

      <label htmlFor="plan-end-date" className="sr-only">
        Hasta (opcional)
      </label>
      <input
        id="plan-end-date"
        type="date"
        value={endDate}
        min={minDate}
        max="2027-12-31"
        onChange={(e) => setEndDate(e.target.value)}
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!valid || busy}
          className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white disabled:opacity-50"
        >
          {busy ? 'Guardando...' : 'Guardar'}
        </button>
        <button type="button" onClick={onCancel} className="rounded border px-3 py-1.5 text-xs">
          Cancelar
        </button>
      </div>
    </form>
  )
}

export default function DayPanel({
  spaceId,
  date,
  currentUserId,
  plans,
  photo,
  onPlansChanged,
  onPhotoChanged,
  onClose,
}: {
  spaceId: string
  date: string
  currentUserId: string
  plans: CalendarPlan[]
  photo: CalendarDayPhoto | null
  onPlansChanged: () => void
  onPhotoChanged: () => void
  onClose: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const dayPlans = plansForDate(plans, date)
  const rawHeading = new Date(`${date}T00:00:00Z`).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  // Tailwind's `capitalize` transforms every word (turning "de" into "De"),
  // so capitalize only the leading character here instead of via CSS.
  const heading = rawHeading.charAt(0).toUpperCase() + rawHeading.slice(1)

  async function handleAdd(title: string, time: string | null, owner: PlanOwner, endDate: string) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase.from('calendar_plans').insert({
      space_id: spaceId,
      date,
      end_date: endDate,
      title,
      time,
      owner,
      created_by: currentUserId,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido guardar el plan. Inténtalo de nuevo.')
      return
    }
    setAdding(false)
    onPlansChanged()
  }

  async function handleEdit(id: string, title: string, time: string | null, owner: PlanOwner, endDate: string) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase
      .from('calendar_plans')
      .update({ title, time, owner, end_date: endDate })
      .eq('id', id)
    setBusy(false)
    if (error) {
      setFormError('No se ha podido guardar el plan. Inténtalo de nuevo.')
      return
    }
    setEditingId(null)
    onPlansChanged()
  }

  async function handleDelete(id: string) {
    if (!window.confirm('¿Eliminar este plan?')) return
    const supabase = createClient()
    const { error } = await supabase.from('calendar_plans').delete().eq('id', id)
    if (error) {
      alert('No se ha podido eliminar el plan.')
      return
    }
    onPlansChanged()
  }

  return (
    <section className="rounded-xl bg-white p-3 text-gray-900 shadow">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold">{heading}</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="text-sm text-gray-500">
          ✕
        </button>
      </div>

      <ul className="mt-2 flex flex-col gap-2">
        {dayPlans.map((p) =>
          editingId === p.id ? (
            <PlanForm
              key={p.id}
              initialTitle={p.title}
              initialTime={formatTime(p.time) ?? ''}
              initialOwner={p.owner}
              initialEndDate={p.end_date !== p.date ? p.end_date : ''}
              minDate={p.date}
              busy={busy}
              error={formError}
              onSubmit={(title, time, owner, endDate) => handleEdit(p.id, title, time, owner, endDate)}
              onCancel={() => {
                setFormError(null)
                setEditingId(null)
              }}
            />
          ) : (
            <li
              key={p.id}
              style={{ borderLeftColor: OWNER_COLOR[p.owner] }}
              className="flex items-center justify-between gap-2 rounded-lg border-l-4 bg-gray-100 p-2 text-sm text-gray-900"
            >
              <span>
                {formatTime(p.time) && <b className="mr-1">{formatTime(p.time)}</b>}
                {p.title}
                {p.end_date !== p.date && (
                  <span className="ml-1 text-xs text-gray-500">
                    (hasta{' '}
                    {new Date(`${p.end_date}T00:00:00Z`).toLocaleDateString('es-ES', {
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                    )
                  </span>
                )}
              </span>
              <span className="flex shrink-0 gap-2 text-xs">
                <button type="button" onClick={() => setEditingId(p.id)} className="text-blue-600 underline">
                  Editar
                </button>
                <button type="button" onClick={() => handleDelete(p.id)} className="text-gray-500 underline">
                  Eliminar
                </button>
              </span>
            </li>
          )
        )}
      </ul>

      {dayPlans.length === 0 && !adding && <p className="mt-2 text-sm text-gray-500">Sin planes todavía.</p>}

      {adding ? (
        <div className="mt-2">
          <PlanForm
            minDate={date}
            busy={busy}
            error={formError}
            onSubmit={handleAdd}
            onCancel={() => {
              setFormError(null)
              setAdding(false)
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-2 w-full rounded-lg border border-blue-600 py-2 text-sm font-semibold text-blue-600"
        >
          + Añadir plan
        </button>
      )}

      <DayPhoto
        spaceId={spaceId}
        date={date}
        uploadedBy={currentUserId}
        photo={photo}
        onChanged={onPhotoChanged}
      />
    </section>
  )
}
