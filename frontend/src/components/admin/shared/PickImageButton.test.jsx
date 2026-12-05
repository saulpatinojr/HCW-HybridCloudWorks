/**
 * PickImageButton, the button that picks an image link from the Image
 * Gallery instead of pasting it (#1951). What must hold: the link is handed
 * over as the gallery stores it, or as a whole web address when the field
 * needs one; a picture with no link that fits is not handed over and the
 * dialog says so; a gallery that cannot be read is an alert and the dialog
 * still closes; focus returns to the button; and nothing in the dialog sends
 * the form the button sits in.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const loadGalleryItems = vi.fn();
const resolveMediaUrl = vi.fn();
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: (...args) => loadGalleryItems(...args),
  getSourceLabel: () => 'Uploaded',
}));
vi.mock('@/lib/functionsBase', () => ({
  resolveMediaUrl: (...args) => resolveMediaUrl(...args),
}));

const { default: PickImageButton, absoluteImageLink } = await import('./PickImageButton');

const STORED = '/api/public/media/covers/an-image.png';
const IMAGE = { id: 'image-1', title: 'Example Image', imageUrl: STORED };
const OTHER = {
  id: 'image-2',
  title: 'Another Example Image',
  imageUrl: 'https://example.com/another-image.png',
};
const NO_LINK = { id: 'image-3', title: 'Image Without A Link', imageUrl: '' };

// The two things the site's own `resolveMediaUrl` does with a stored path.
/** With the API on the site's own address: leave the path as it is. */
const apiOnTheSameAddress = (url) => (typeof url === 'string' ? url.trim() : '');
/** With the API on another address: put that address in front of the path. */
const apiOnAnotherAddress = (url) => {
  const value = apiOnTheSameAddress(url);
  return value.startsWith('/api/') ? `https://api.example.com${value}` : value;
};

const LABEL = 'Pick an image';
const dialog = () => within(screen.getByRole('dialog', { name: LABEL }));
/** The "Use image" button on the card of the picture with this title. */
async function addButton(title) {
  const name = await dialog().findByText(title);
  return within(name.parentElement).getByRole('button', { name: /Use image/ });
}

/** Render the button, press it and wait for the dialog. Answers the button and `onPick`. */
async function openPicker(props = {}) {
  const onPick = vi.fn();
  render(<PickImageButton onPick={onPick} {...props} />);
  const button = screen.getByRole('button', { name: LABEL });
  fireEvent.click(button);
  await screen.findByRole('dialog', { name: LABEL });
  return { button, onPick };
}

beforeEach(() => {
  loadGalleryItems.mockReset().mockResolvedValue([IMAGE, OTHER, NO_LINK]);
  resolveMediaUrl.mockReset().mockImplementation(apiOnAnotherAddress);
});

describe('absoluteImageLink', () => {
  it('is the whole address the site resolves a stored path to', () => {
    expect(absoluteImageLink(STORED, 'https://example.com')).toBe(
      'https://api.example.com/api/public/media/covers/an-image.png'
    );
  });

  it('puts the address the portal is open on in front of a path that is still without one', () => {
    resolveMediaUrl.mockImplementation(apiOnTheSameAddress);
    expect(absoluteImageLink(STORED, 'https://example.com')).toBe(
      'https://example.com/api/public/media/covers/an-image.png'
    );
    // One slash between the two, whatever the address ends with.
    expect(absoluteImageLink(STORED, 'https://example.com/')).toBe(
      'https://example.com/api/public/media/covers/an-image.png'
    );
    // With no address named, the one this page is open on.
    expect(absoluteImageLink(STORED)).toBe(`${window.location.origin}${STORED}`);
  });

  it('leaves a whole address as it is', () => {
    expect(absoluteImageLink('https://example.com/an-image.png', 'https://example.org')).toBe(
      'https://example.com/an-image.png'
    );
  });

  it('is empty for anything that does not come out as an http or https address', () => {
    resolveMediaUrl.mockImplementation(apiOnTheSameAddress);
    for (const url of ['', '   ', null, undefined, 'an-image.png', 'data:image/png;base64,AAAA']) {
      expect(absoluteImageLink(url, 'https://example.com'), String(url)).toBe('');
    }
    // An address that starts with two slashes names another site without saying how to reach it.
    expect(absoluteImageLink('//example.org/an-image.png', 'https://example.com')).toBe('');
  });
});

describe('the button', () => {
  it('shows one word, is named in full, and is a plain button', () => {
    render(<PickImageButton onPick={vi.fn()} />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(LABEL.startsWith(button.textContent.trim())).toBe(true);
    expect(button).toHaveAttribute('type', 'button');
    // The gallery is not read until the button is pressed.
    expect(loadGalleryItems).not.toHaveBeenCalled();
  });
});

describe('the button’s description', () => {
  it('is none unless the form names a line, and then it is that line', () => {
    const { unmount } = render(<PickImageButton onPick={vi.fn()} />);
    expect(screen.getByRole('button', { name: LABEL })).not.toHaveAttribute('aria-describedby');
    unmount();
    render(
      <>
        <PickImageButton describedBy="an-image-note" onPick={vi.fn()} />
        <p id="an-image-note">One image is chosen.</p>
      </>
    );
    expect(screen.getByRole('button', { name: LABEL })).toHaveAccessibleDescription(
      'One image is chosen.'
    );
  });
});

describe('the line under the dialog’s heading', () => {
  it('is the shared one, which says the field can still be typed into, when the form gives none', async () => {
    await openPicker();
    expect(dialog().getByText(/You can still type or paste into the field/)).toBeInTheDocument();
  });

  it('is the form’s own when it gives one, for an image that has no box to type in', async () => {
    await openPicker({ description: 'Press one to use it as the cover.' });
    expect(dialog().getByText('Press one to use it as the cover.')).toBeInTheDocument();
    expect(dialog().queryByText(/type or paste/)).not.toBeInTheDocument();
  });
});

describe('which pictures are listed', () => {
  it('lists every picture when the form names no provider, as every form did before', async () => {
    await openPicker();
    await addButton('Example Image');
    expect(loadGalleryItems).toHaveBeenCalledWith({ q: '', provider: undefined, limit: 48 });
  });

  it('lists only the pictures filed under the provider the form names', async () => {
    await openPicker({ provider: 'azure' });
    await addButton('Example Image');
    expect(loadGalleryItems).toHaveBeenCalledWith({ q: '', provider: 'azure', limit: 48 });
  });
});

describe('a pick', () => {
  it('hands over the link as the gallery stores it, closes the dialog and returns focus to the button', async () => {
    const { button, onPick } = await openPicker();
    fireEvent.click(await addButton('Example Image'));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(STORED, IMAGE);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('hands over a whole web address when the field needs one (absolute)', async () => {
    const { onPick } = await openPicker({ absolute: true });
    fireEvent.click(await addButton('Example Image'));
    expect(onPick).toHaveBeenCalledWith(
      'https://api.example.com/api/public/media/covers/an-image.png',
      IMAGE
    );
  });

  it('does not hand over a picture with no link: it says so, stays open, and another can be picked', async () => {
    const { onPick } = await openPicker({ absolute: true });
    fireEvent.click(await addButton('Image Without A Link'));
    expect(onPick).not.toHaveBeenCalled();
    expect(dialog().getByRole('alert')).toHaveTextContent(
      '"Image Without A Link" has no link this field can take. Pick another one.'
    );
    // No paragraph space under the line, so it sits close to the list (#2064).
    expect(dialog().getByRole('alert')).toHaveClass('mb-0');
    fireEvent.click(await addButton('Another Example Image'));
    expect(onPick).toHaveBeenCalledWith('https://example.com/another-image.png', OTHER);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('does not hand over an empty link when the link is taken as stored either', async () => {
    const { onPick } = await openPicker();
    fireEvent.click(await addButton('Image Without A Link'));
    expect(onPick).not.toHaveBeenCalled();
    expect(dialog().getByRole('alert')).toBeInTheDocument();
  });

  it('says so again for a second picture that cannot be used, naming that one', async () => {
    loadGalleryItems.mockResolvedValue([
      NO_LINK,
      { id: 'image-4', title: 'Another Image Without A Link', imageUrl: '   ' },
    ]);
    await openPicker();
    fireEvent.click(await addButton('Image Without A Link'));
    const first = dialog().getByRole('alert');
    expect(first).toHaveTextContent('"Image Without A Link" has no link');
    fireEvent.click(await addButton('Another Image Without A Link'));
    const second = dialog().getByRole('alert');
    expect(second).toHaveTextContent('"Another Image Without A Link" has no link');
    // A new alert, not the old one with its words changed: a screen reader
    // announces an alert when it appears.
    expect(second).not.toBe(first);
    expect(first).not.toBeInTheDocument();
    expect(dialog().getAllByRole('alert')).toHaveLength(1);
  });

  it('says so again when the same unusable picture is pressed twice', async () => {
    await openPicker();
    fireEvent.click(await addButton('Image Without A Link'));
    const first = dialog().getByRole('alert');
    fireEvent.click(await addButton('Image Without A Link'));
    const second = dialog().getByRole('alert');
    // The words are the same, so only a new alert is announced.
    expect(second).toHaveTextContent(first.textContent);
    expect(second).not.toBe(first);
    expect(first).not.toBeInTheDocument();
  });

  it('calls a picture with no name "That image"', async () => {
    loadGalleryItems.mockResolvedValue([{ id: 'image-5', articleId: 'a-5', imageUrl: '' }]);
    await openPicker();
    fireEvent.click(await dialog().findByRole('button', { name: /Use image/ }));
    expect(dialog().getByRole('alert')).toHaveTextContent('That image has no link');
  });
});

describe('the words on each picture’s button', () => {
  it('are "Use image" in this dialog, which tells the reader to press one to use it', async () => {
    await openPicker();
    const buttons = await dialog().findAllByRole('button', { name: /Use image/ });
    expect(buttons).toHaveLength(3);
    expect(dialog().queryByRole('button', { name: /Add Image/ })).not.toBeInTheDocument();
    expect(dialog().getByText(/Press one to use it/)).toBeInTheDocument();
  });
});

describe('a gallery that cannot be read', () => {
  it('says so in the dialog, and still closes with focus on the button', async () => {
    loadGalleryItems.mockRejectedValue(new Error('the service is busy'));
    const { button, onPick } = await openPicker();
    const alert = await dialog().findByRole('alert');
    expect(alert).toHaveTextContent('Gallery unavailable');
    expect(alert).toHaveTextContent('the service is busy');
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('inside a form', () => {
  it('sends the form on no press in the dialog, and draws the gallery’s search box outside it', async () => {
    const onSubmit = vi.fn((event) => event.preventDefault());
    const onPick = vi.fn();
    render(
      <form aria-label="A form" onSubmit={onSubmit}>
        <PickImageButton onPick={onPick} />
        <button type="submit">Save</button>
      </form>
    );
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    const add = await addButton('Example Image');
    const search = dialog().getByRole('textbox', { name: 'Search the image gallery' });
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.click(dialog().getByRole('button', { name: 'Refresh gallery' }));
    for (const each of dialog().getAllByRole('button')) expect(each.form).toBeNull();
    fireEvent.click(add);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
