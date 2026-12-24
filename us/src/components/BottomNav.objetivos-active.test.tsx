import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import BottomNav from './BottomNav'

vi.mock('next/navigation', () => ({
  usePathname: () => '/objetivos',
}))

describe('BottomNav on /objetivos', () => {
  it('highlights "Retos y objetivos" when visiting /objetivos', () => {
    render(<BottomNav />)
    expect(screen.getByRole('link', { name: /retos y objetivos/i })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })
})
