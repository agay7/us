import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PostForm from './PostForm'

describe('PostForm', () => {
  it('shows rating and body, not cover/pages, for a non-libros review category', () => {
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByRole('radiogroup', { name: 'Nota' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Qué te ha parecido')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Páginas totales')).not.toBeInTheDocument()
  })

  it('shows cover and total pages, not rating/body, for the libros category', () => {
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.queryByRole('radiogroup', { name: 'Nota' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Qué te ha parecido')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Páginas totales')).toBeInTheDocument()
  })

  it('switches fields when the category changes from libros to another category', async () => {
    const user = userEvent.setup()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    await user.selectOptions(screen.getByLabelText('Categoría'), 'restaurantes')
    expect(screen.getByRole('radiogroup', { name: 'Nota' })).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Páginas totales')).not.toBeInTheDocument()
  })

  it('disables submit until title and total pages are set for libros (cover stays optional)', async () => {
    const user = userEvent.setup()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    const submit = screen.getByRole('button', { name: 'Publicar' })
    expect(submit).toBeDisabled()

    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')
    expect(submit).toBeDisabled() // still missing total pages

    await user.type(screen.getByPlaceholderText('Páginas totales'), '400')
    expect(submit).not.toBeDisabled() // cover was never provided, and that's fine
  })

  it('keeps submit disabled for a non-integer total pages value, enabled for an integer one', async () => {
    const user = userEvent.setup()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    const submit = screen.getByRole('button', { name: 'Publicar' })
    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')

    await user.type(screen.getByPlaceholderText('Páginas totales'), '250.5')
    expect(submit).toBeDisabled()

    await user.clear(screen.getByPlaceholderText('Páginas totales'))
    await user.type(screen.getByPlaceholderText('Páginas totales'), '250')
    expect(submit).not.toBeDisabled()
  })

  it('submits libros values with body/rating null and the typed total pages', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')
    await user.type(screen.getByPlaceholderText('Páginas totales'), '400')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'review',
      title: 'Proyecto Hail Mary',
      body: null,
      category: 'libros',
      rating: null,
      coverFile: null,
      totalPages: 400,
      place: null,
      eventDate: null,
      price: null,
      favoriteCharacter: null,
    })
  })

  it('shows the cover preview and includes the file in onSubmit once one is selected', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const createObjectURL = vi.fn(() => 'blob:mock-preview-url')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })

    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    const file = new File(['cover bytes'], 'cover.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Foto (opcional)'), file)

    expect(createObjectURL).toHaveBeenCalledWith(file)
    const preview = await screen.findByAltText('Vista previa de la foto')
    expect(preview).toHaveAttribute('src', 'blob:mock-preview-url')

    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')
    await user.type(screen.getByPlaceholderText('Páginas totales'), '400')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ coverFile: file, totalPages: 400 }))
    vi.unstubAllGlobals()
  })

  it('shows the photo picker for every review category, not just libros', () => {
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
  })

  it('shows place/date for cervezas, plus price for restaurantes, plus favorite character for peliculas', () => {
    const { rerender } = render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Lugar (opcional)')).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()

    rerender(
      <PostForm kind="review" initialCategory="restaurantes" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Lugar (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Precio en € (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()

    rerender(
      <PostForm kind="review" initialCategory="peliculas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Dónde lo visteis (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Personaje favorito (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
  })

  it('shows none of the new fields for libros, but still shows the photo picker', () => {
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Lugar (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Fecha (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()
  })

  it('does not require any of the new fields to submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Qué reseñas'), 'Una IPA')
    await user.click(screen.getByRole('radio', { name: '8 de 10' }))
    await user.type(screen.getByPlaceholderText('Qué te ha parecido'), 'Muy rica')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ place: null, eventDate: null, price: null, favoriteCharacter: null, coverFile: null })
    )
  })

  it('submits place, date, and price for a restaurantes review', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="restaurantes" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Qué reseñas'), 'Casa Pepe')
    await user.click(screen.getByRole('radio', { name: '9 de 10' }))
    await user.type(screen.getByPlaceholderText('Qué te ha parecido'), 'Genial')
    await user.type(screen.getByPlaceholderText('Lugar (opcional)'), 'Centro')
    fireEvent.change(screen.getByLabelText('Fecha (opcional)'), { target: { value: '2027-03-12' } })
    await user.type(screen.getByPlaceholderText('Precio en € (opcional)'), '25.5')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ place: 'Centro', eventDate: '2027-03-12', price: 25.5, favoriteCharacter: null })
    )
  })
})
