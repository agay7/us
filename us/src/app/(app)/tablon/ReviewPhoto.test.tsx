import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReviewPhoto from './ReviewPhoto'

describe('ReviewPhoto', () => {
  it('shows a placeholder and "Añadir foto" when there is no photo yet', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />)
    expect(screen.getByRole('img', { name: 'Sin foto' })).toBeInTheDocument()
    expect(screen.getByText('Añadir foto')).toBeInTheDocument()
  })

  it('shows the photo and "Cambiar foto" when a URL is provided', () => {
    render(
      <ReviewPhoto postId="p1" photoUrl="https://example.com/photo.jpg" onUpload={() => {}} uploading={false} error={null} />
    )
    expect(screen.getByRole('img', { name: 'Foto de la reseña' })).toHaveAttribute(
      'src',
      'https://example.com/photo.jpg'
    )
    expect(screen.getByText('Cambiar foto')).toBeInTheDocument()
  })

  it('calls onUpload with the picked file', async () => {
    const user = userEvent.setup()
    const onUpload = vi.fn()
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={onUpload} uploading={false} error={null} />)
    const file = new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Añadir foto'), file)
    expect(onUpload).toHaveBeenCalledWith(file)
  })

  it('shows "Subiendo..." and disables the input while uploading', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={true} error={null} />)
    expect(screen.getByText('Subiendo...')).toBeInTheDocument()
    expect(screen.getByLabelText('Subiendo...')).toBeDisabled()
  })

  it('shows the error message when present', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error="No se ha podido subir." />)
    expect(screen.getByText('No se ha podido subir.')).toBeInTheDocument()
  })

  it('uses a different input id per post, so two cards on the same page never collide', () => {
    const { container } = render(
      <>
        <ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />
        <ReviewPhoto postId="p2" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />
      </>
    )
    const ids = Array.from(container.querySelectorAll('input[type=file]')).map((el) => el.id)
    expect(new Set(ids).size).toBe(2)
  })
})
