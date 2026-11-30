/**
 * The certification editor's image link, picked from the Image Gallery
 * instead of pasted (#1951). What must hold: a pick fills Image URL with the
 * link as the gallery stores it; the picked value is checked on save exactly
 * as a typed one is, and saved; the editor stays open behind the picker and
 * only the picker closes; a gallery that cannot be read leaves the field
 * usable; nothing in the picker saves the certification; and a picked
 * picture is never deleted as an abandoned upload.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const postJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();
const loadGalleryItems = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  getJSON: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: (...args) => loadGalleryItems(...args),
  getSourceLabel: () => 'Uploaded',
}));
// The pieces box under a saved certification is tested on
// CertificationsPage.test.jsx, with the router it links through.
vi.mock('./CertPipeline', () => ({ default: () => null }));

const { default: CertEditor } = await import('./CertEditor');

const STORED = '/api/public/media/covers/an-image.png';
const IMAGE = { id: 'image-1', title: 'Example Image', imageUrl: STORED };
const ODD = { id: 'image-2', title: 'Image With An Odd Link', imageUrl: 'not a link' };

const LABEL = 'Pick an image';

function openEditor() {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<CertEditor cert={{}} allCerts={[]} onClose={onClose} onSaved={onSaved} />);
  return { onClose, onSaved };
}

const imageField = () => screen.getByLabelText('Image URL');

/** Press Pick beside Image URL and wait for the gallery's dialog. */
async function openPicker() {
  const button = screen.getByRole('button', { name: LABEL });
  fireEvent.click(button);
  return { button, dialog: within(await screen.findByRole('dialog', { name: LABEL })) };
}

/** The "Add Image" button on the card of the picture with this title. */
async function addButton(dialog, title) {
  const name = await dialog.findByText(title);
  return within(name.parentElement).getByRole('button', { name: /Add Image/ });
}

/** Only the editor is open again: the picker's dialog has gone. */
const pickerClosed = () =>
  waitFor(() => expect(screen.queryByRole('dialog', { name: LABEL })).not.toBeInTheDocument());

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ id: 'cert-new' });
  sendJSON.mockReset().mockResolvedValue({ success: true });
  toast.mockReset();
  loadGalleryItems.mockReset().mockResolvedValue([IMAGE, ODD]);
});

describe('the image link, picked from the Image Gallery', () => {
  it('fills Image URL with the link as the gallery stores it, and leaves the editor open', async () => {
    const { onClose } = openEditor();
    expect(imageField()).toHaveValue('');
    const { button, dialog } = await openPicker();
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await pickerClosed();

    expect(imageField()).toHaveValue(STORED);
    expect(screen.getByRole('dialog', { name: 'Add Certification' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(button).toHaveFocus());
    // Picking saved nothing.
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('saves the picked link with the certification, through the editor’s own check', async () => {
    const { onSaved } = openEditor();
    fireEvent.change(screen.getByLabelText('Name *'), {
      target: { value: 'Example Certification' },
    });
    const { dialog } = await openPicker();
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await pickerClosed();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    expect(postJSON).toHaveBeenCalledWith(
      'cms/certifications',
      expect.objectContaining({ name: 'Example Certification', imageUrl: STORED })
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('holds a picked value to the same check as a typed one: a link the field cannot take is refused on save', async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText('Name *'), {
      target: { value: 'Example Certification' },
    });
    const { dialog } = await openPicker();
    fireEvent.click(await addButton(dialog, 'Image With An Odd Link'));
    await pickerClosed();
    expect(imageField()).toHaveValue('not a link');

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(
      await screen.findByText('Must be an http(s) URL or an uploaded image path.')
    ).toBeInTheDocument();
    expect(imageField()).toHaveAttribute('aria-invalid', 'true');
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('can still be typed into, before and after a pick', async () => {
    openEditor();
    fireEvent.change(imageField(), { target: { value: 'https://example.com/typed.png' } });
    expect(imageField()).toHaveValue('https://example.com/typed.png');
    const { dialog } = await openPicker();
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await pickerClosed();
    expect(imageField()).toHaveValue(STORED);
    fireEvent.change(imageField(), { target: { value: 'https://example.com/typed-again.png' } });
    expect(imageField()).toHaveValue('https://example.com/typed-again.png');
  });

  it('closes only the picker on Escape, not the editor behind it', async () => {
    const { onClose } = openEditor();
    await openPicker();
    fireEvent.keyDown(screen.getByRole('dialog', { name: LABEL }), { key: 'Escape' });
    await pickerClosed();
    expect(screen.getByRole('dialog', { name: 'Add Certification' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves the field usable when the gallery cannot be read', async () => {
    loadGalleryItems.mockRejectedValue(new Error('the service is busy'));
    const { onClose } = openEditor();
    const { button, dialog } = await openPicker();
    expect(await dialog.findByRole('alert')).toHaveTextContent('Gallery unavailable');
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await pickerClosed();
    await waitFor(() => expect(button).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(imageField(), { target: { value: 'https://example.com/pasted.png' } });
    expect(imageField()).toHaveValue('https://example.com/pasted.png');
  });

  it('never saves the certification from inside the picker', async () => {
    openEditor();
    fireEvent.change(screen.getByLabelText('Name *'), {
      target: { value: 'Example Certification' },
    });
    const { dialog } = await openPicker();
    await addButton(dialog, 'Example Image');
    const search = dialog.getByRole('textbox', { name: 'Search the image gallery' });
    // The search box belongs to no form, so Enter in it has nothing to send.
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.click(dialog.getByRole('button', { name: 'Refresh gallery' }));
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await pickerClosed();
    expect(postJSON).not.toHaveBeenCalled();
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('does not delete a picked picture when the editor is cancelled: it is not one of the editor’s uploads', async () => {
    const { onClose } = openEditor();
    const { dialog } = await openPicker();
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await pickerClosed();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('sits beside Image URL, shows at most three words, and leaves the upload box as it was', () => {
    openEditor();
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.parentElement).toBe(imageField().parentElement);
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(button).toHaveAttribute('type', 'button');
    // The field may shrink to make room, so the pair fits a phone's width.
    expect(imageField().parentElement).toHaveClass('flex', '[&>*]:min-w-0');
    // The upload box is still there, above the field.
    expect(screen.getByText('Drag & drop or click to upload')).toBeInTheDocument();
  });
});
