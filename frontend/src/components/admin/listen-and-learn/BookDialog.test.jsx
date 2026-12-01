/**
 * The book dialog's cover (#1984). What must hold: the cover is picked from
 * the Image Gallery in a dialog of its own, which lists the pictures filed
 * under the book's provider as the form always did; the picture chosen is
 * shown, saved with the book, and can be taken away; and Enter in the
 * gallery's search box cannot send the book's form.
 *
 * The form's own rules (what a save sends) are tested in bookForm.test.js.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const loadGalleryItems = vi.fn();
// Only the call to the server is replaced: the gallery and its button are the real ones.
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: (...args) => loadGalleryItems(...args),
  getSourceLabel: () => 'Uploaded',
}));
vi.mock('@/lib/functionsBase', () => ({ resolveMediaUrl: (url) => url }));
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const { default: BookDialog } = await import('./BookDialog');

const COVER = {
  id: 'image-1',
  title: 'Example Cover',
  imageUrl: '/api/public/media/covers/an-example-cover.png',
};

const PICK = 'Pick a cover';
const book = () => within(screen.getByRole('dialog', { name: 'New book or course' }));
const gallery = () => within(screen.getByRole('dialog', { name: PICK }));
const cover = () => within(book().getByRole('group', { name: 'Cover' }));
const galleryIsClosed = () =>
  waitFor(() => expect(screen.queryByRole('dialog', { name: PICK })).not.toBeInTheDocument());

function renderDialog() {
  const onSave = vi.fn().mockResolvedValue(null);
  const onClose = vi.fn();
  render(<BookDialog open book={null} catalog={null} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
}

/** Press the cover's Pick button, wait for the gallery, and answer its one picture's button. */
async function openGallery() {
  fireEvent.click(cover().getByRole('button', { name: PICK }));
  await screen.findByRole('dialog', { name: PICK });
  return gallery().findByRole('button', { name: /Use image/ });
}

const typeTitle = (value) =>
  fireEvent.change(book().getByRole('textbox', { name: 'Title' }), { target: { value } });

beforeEach(() => {
  loadGalleryItems.mockReset().mockResolvedValue([COVER]);
});

describe('the book dialog’s cover', () => {
  it('has a Pick button named for what it picks, and reads no pictures until it is pressed', () => {
    renderDialog();
    const button = cover().getByRole('button', { name: PICK });
    expect(button).toHaveTextContent('Pick');
    expect(button).toHaveAttribute('type', 'button');
    expect(loadGalleryItems).not.toHaveBeenCalled();
  });

  it('lists the pictures filed under the book’s provider, as the form always did', async () => {
    renderDialog();
    await openGallery();
    expect(loadGalleryItems).toHaveBeenCalledWith({ q: '', provider: 'azure', limit: 48 });
    // The cover has no box to type a link in, and the dialog does not say it has.
    expect(gallery().getByText('Press one to use it as the cover.')).toBeInTheDocument();
    expect(gallery().queryByText(/type or paste/)).not.toBeInTheDocument();
  });

  it('follows the provider when the owner changes it', async () => {
    renderDialog();
    fireEvent.change(book().getByRole('combobox', { name: /Provider/ }), {
      target: { value: 'aws' },
    });
    await openGallery();
    expect(loadGalleryItems).toHaveBeenCalledWith({ q: '', provider: 'aws', limit: 48 });
  });

  it('shows the picture chosen, returns focus to the button, and saves it with the book', async () => {
    const { onSave } = renderDialog();
    typeTitle('Example Book');
    fireEvent.click(await openGallery());
    await galleryIsClosed();
    await waitFor(() => expect(cover().getByRole('button', { name: PICK })).toHaveFocus());
    expect(cover().getByRole('button', { name: /Remove cover/ })).toBeVisible();
    // Choosing a cover saves nothing by itself.
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(book().getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      title: 'Example Book',
      coverImageUrl: COVER.imageUrl,
    });
  });

  it('can be taken away again', async () => {
    const { onSave } = renderDialog();
    typeTitle('Example Book');
    fireEvent.click(await openGallery());
    await galleryIsClosed();
    fireEvent.click(cover().getByRole('button', { name: /Remove cover/ }));
    expect(cover().queryByRole('button', { name: /Remove cover/ })).not.toBeInTheDocument();
    fireEvent.click(book().getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].coverImageUrl).toBeNull();
  });

  it('does not send the form when Enter is pressed in the gallery’s search box', async () => {
    const { onSave, onClose } = renderDialog();
    // A form that is ready to be sent, so a stray submit would save the book.
    typeTitle('Example Book');
    await openGallery();
    const search = gallery().getByRole('textbox', { name: 'Search the image gallery' });
    // The gallery is drawn outside the form, so its search box belongs to none.
    expect(search.form).toBeNull();
    expect(screen.getByRole('dialog', { name: PICK }).closest('form')).toBeNull();
    // What a browser does for Enter in a text box: send the form it belongs to.
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    search.form?.requestSubmit();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: PICK })).toBeInTheDocument();
  });
});
