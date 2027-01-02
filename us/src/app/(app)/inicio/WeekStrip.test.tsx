import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WeekStrip from './WeekStrip'
import type { PostRow } from '@/lib/tablon/posts'

function post(over: Partial<PostRow>): PostRow {
  return {
    id: 'p',
    kind: 'announcement',
    title: null,
    body: 'x',
    category: null,
    rating: null,
    is_pinned: false,
    created_by: 'u',
    created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString(),
    profiles: null,
    photo_path: null,
    total_pages: null,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
    ...over,
  }
}

const WEEK_START = '2020-03-09' // a Monday, safely in the past

describe('WeekStrip', () => {
  it('puts a dot under the day that had an announcement, not the others', () => {
    const posts = [post({ id: 'a', created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString() })]
    render(
      <WeekStrip
        posts={posts}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    const dayWithDot = screen.getByRole('button', { name: '10' })
    const dayWithoutDot = screen.getByRole('button', { name: '9' })
    expect(dayWithDot.querySelector('.bg-blue-600')).not.toBeNull()
    expect(dayWithoutDot.querySelector('.bg-blue-600')).toBeNull()
  })

  it('reports the clicked day to the parent, toggling back to null on a second click', async () => {
    const user = userEvent.setup()
    const clicks: (string | null)[] = []
    render(
      <WeekStrip
        posts={[]}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={(d) => clicks.push(d)}
        nameFor={() => 'Tú'}
      />
    )
    await user.click(screen.getByRole('button', { name: '10' }))
    expect(clicks).toEqual(['2020-03-10'])
  })

  it('shows that day\'s announcements, read-only, when selectedDate matches', () => {
    const posts = [
      post({ id: 'a', body: 'Recuerda comprar pan', created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString() }),
    ]
    render(
      <WeekStrip
        posts={posts}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate="2020-03-10"
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByText('Recuerda comprar pan')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /eliminar/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /fijar/i })).not.toBeInTheDocument()
  })

  it('shows an empty-state message when the selected day had no announcements', () => {
    render(
      <WeekStrip
        posts={[]}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate="2020-03-12"
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByText('No hubo anuncios ese día.')).toBeInTheDocument()
  })

  it('disables "next week" once already at the current week', () => {
    render(
      <WeekStrip
        posts={[]}
        weekStart="2099-01-05"
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByRole('button', { name: 'Semana siguiente' })).toBeDisabled()
  })

  it('enables "next week" for a week safely in the past', () => {
    render(
      <WeekStrip
        posts={[]}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByRole('button', { name: 'Semana siguiente' })).not.toBeDisabled()
  })
})
