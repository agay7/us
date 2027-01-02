import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookCard from './BookCard'
import type { PostRow } from '@/lib/tablon/posts'

function book(over: Partial<PostRow> = {}): PostRow {
  return {
    id: 'b1',
    kind: 'review',
    title: 'Proyecto Hail Mary',
    body: null,
    category: 'libros',
    rating: null,
    is_pinned: false,
    created_by: 'u1',
    created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString(),
    profiles: null,
    photo_path: null,
    total_pages: 400,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
    ...over,
  }
}

describe('BookCard', () => {
  it('shows a placeholder icon when there is no photo', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByRole('img', { name: 'Sin foto' })).toBeInTheDocument()
  })

  it('shows the photo when a URL is provided', () => {
    render(
      <BookCard post={book()} photoUrl="https://example.com/cover.jpg" currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByRole('img', { name: 'Foto de la reseña' })).toHaveAttribute('src', 'https://example.com/cover.jpg')
  })

  it('wires the photo upload callback through to ReviewPhoto', async () => {
    const user = userEvent.setup()
    const onPhotoUpload = vi.fn()
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={onPhotoUpload} photoUploading={false} photoError={null} />
    )
    const file = new File(['bytes'], 'cover.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Añadir foto'), file)
    expect(onPhotoUpload).toHaveBeenCalledWith(file)
  })

  it('shows both readers\' progress, with only "Tú" editable', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByText('100/400 · 25%')).toBeInTheDocument()
    expect(screen.getByText('50/400 · 13%')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Guardar' })).toHaveLength(1)
  })

  it('shows "Terminado" once a reader reaches the total', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={400} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByText('✓ Terminado')).toBeInTheDocument()
  })

  it('saves the clamped page typed into the input', async () => {
    const user = userEvent.setup()
    const onSaveProgress = vi.fn()
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={onSaveProgress} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    const input = screen.getByLabelText('Página actual')
    await user.clear(input)
    await user.type(input, '9999')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSaveProgress).toHaveBeenCalledWith(400) // clamped to total_pages
  })

  it('saves the clamped page typed into the input (lower bound)', async () => {
    const user = userEvent.setup()
    const onSaveProgress = vi.fn()
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={onSaveProgress} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    const input = screen.getByLabelText('Página actual')
    await user.clear(input)
    await user.type(input, '-5')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSaveProgress).toHaveBeenCalledWith(0) // clamped to 0
  })

  it('saves the original page, not 0, when the input is cleared entirely', async () => {
    const user = userEvent.setup()
    const onSaveProgress = vi.fn()
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={onSaveProgress} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    const input = screen.getByLabelText('Página actual')
    await user.clear(input)
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSaveProgress).toHaveBeenCalledWith(100) // falls back to the current page, not 0
  })

  it('disables the input and button, and shows "Guardando...", while saving', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={true} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled()
    expect(screen.getByLabelText('Página actual')).toBeDisabled()
  })

  it('shows the save error when present', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError="No se ha podido guardar." onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByText('No se ha podido guardar.')).toBeInTheDocument()
  })
})
