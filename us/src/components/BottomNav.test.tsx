import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import BottomNav from './BottomNav'

vi.mock('next/navigation', () => ({
  usePathname: () => '/viajes',
}))

describe('BottomNav', () => {
  it('marks the current section as active', () => {
    render(<BottomNav />)
    expect(screen.getByRole('link', { name: /viajes/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /inicio/i })).not.toHaveAttribute('aria-current')
  })

  it('renders five sections, with Retos and Objetivos merged into one', () => {
    render(<BottomNav />)
    ;['Inicio', 'Viajes', 'Reseñas', 'Retos y objetivos', 'Calendario'].forEach((label) => {
      expect(screen.getByRole('link', { name: new RegExp(label, 'i') })).toBeInTheDocument()
    })
    expect(screen.getAllByRole('link')).toHaveLength(5)
  })

  it('does not list Perfil (it lives in the top-right avatar)', () => {
    render(<BottomNav />)
    expect(screen.queryByRole('link', { name: /perfil/i })).not.toBeInTheDocument()
  })
})
