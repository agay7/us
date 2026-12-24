import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import RetosObjetivosTabs from './RetosObjetivosTabs'

vi.mock('next/navigation', () => ({
  usePathname: () => '/retos',
}))

describe('RetosObjetivosTabs', () => {
  it('renders both tabs and marks the current route selected', () => {
    render(<RetosObjetivosTabs />)
    expect(screen.getByRole('tab', { name: 'Retos' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Objetivos' })).toHaveAttribute('aria-selected', 'false')
  })
})
