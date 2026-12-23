import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import BottomNav from './BottomNav'

vi.mock('next/navigation', () => ({
  usePathname: () => '/viajes',
}))

// Avatar (rendered for the Perfil tab) fetches from Supabase on mount —
// stub the client so this nav-behavior test doesn't need real env vars or
// a network call, same as mocking any other external dependency.
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null }),
        }),
      }),
    }),
  }),
}))

describe('BottomNav', () => {
  it('marks the current section as active', () => {
    render(<BottomNav userId="user-1" userName="Alberto" />)
    expect(screen.getByRole('link', { name: /viajes/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /inicio/i })).not.toHaveAttribute('aria-current')
  })

  it('renders all five sections', () => {
    render(<BottomNav userId="user-1" userName="Alberto" />)
    ;['Inicio', 'Viajes', 'Retos', 'Objetivos', 'Perfil'].forEach((label) => {
      expect(screen.getByRole('link', { name: new RegExp(label, 'i') })).toBeInTheDocument()
    })
  })
})
