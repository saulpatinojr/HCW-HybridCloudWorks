/**
 * A gallery upload has to produce an image something can display.
 *
 * The defect (#602): uploads went to the `content` container. Every container
 * is private in Terraform, and only those in PUBLIC_MEDIA_CONTAINERS are
 * reachable through the media delivery route — so the upload route answered
 * 200 with `url: ''` by design, and the page wrote that empty string into the
 * gallery record. The image stored fine and was then unusable: no thumbnail on
 * the card, and "Use this image" handed an empty hero URL to the submit page.
 *
 * Nothing failed. That is what these tests are for — the container is asserted
 * because it is the fix, and the empty-URL guard is asserted because it is what
 * makes the next such mistake loud instead of silent.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import ImageGalleryPage from './ImageGalleryPage';

const postJSON = vi.fn();
const uploadImageFile = vi.fn();

// The listing call. A bare array is accepted (asListing wraps it), so these
// tests describe items, not envelopes.
const queryGalleryImages = vi.fn(() => Promise.resolve([]));

vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: vi.fn(() => Promise.resolve({ items: [] })),
  sendJSON: vi.fn(() => Promise.resolve({ folders: ['default'] })),
}));
// Only the network read is replaced; the derived-list helpers stay real, so
// the filter dropdowns below are rendered from the real code path.
vi.mock('@/lib/imageGallery', async (importOriginal) => ({
  ...(await importOriginal()),
  queryGalleryImages: (...args) => queryGalleryImages(...args),
}));
const navigate = vi.fn();
vi.mock('react-router', () => ({
  useNavigate: () => navigate,
  // A link to another admin page is drawn as a plain link here (shared/AdminLink.jsx).
  useInRouterContext: () => false,
  useLocation: () => ({ pathname: '/admin/image-gallery', search: '' }),
}));
// The real module's validation is exercised as itself in imageUpload.test.js;
// here only the network call is replaced, so publicImageFileProblem and
// PUBLIC_IMAGE_EXTENSIONS stay real and the picker's accept list is the real
// one.
vi.mock('@/lib/imageUpload', async (importOriginal) => ({
  ...(await importOriginal()),
  uploadImageFile: (...args) => uploadImageFile(...args),
}));

const png = () => new File([new Uint8Array([1, 2, 3])], 'hero.png', { type: 'image/png' });
const svg = () => new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });

/** Open the collapsible upload panel if it is not already open. */
function openUploadPanel() {
  if (!document.querySelector('input[type="file"]')) {
    fireEvent.click(screen.getByRole('button', { name: /add images/i }));
  }
}

/** Queue files on the picker and press Upload. */
async function upload(files) {
  openUploadPanel();
  const picker = document.querySelector('input[type="file"]');
  fireEvent.change(picker, { target: { files } });
  const button = await screen.findByRole('button', { name: /upload/i });
  fireEvent.click(button);
}

function recordCalls() {
  return postJSON.mock.calls.filter(([route]) => route === 'createManualGalleryImageRecord');
}

/**
 * A browser that can redraw an image. An upload first makes a copy with
 * nothing but the pixels, and refuses a file it cannot redraw, so these
 * tests need what every real browser has and jsdom does not.
 */
function stubImageRedraw() {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 4, height: 2, close: vi.fn() }))
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: vi.fn() };
      }
      async convertToBlob({ type }) {
        return new Blob([new Uint8Array([1])], { type });
      }
    }
  );
}

describe('a gallery upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubImageRedraw();
    postJSON.mockResolvedValue({ items: [] });
    queryGalleryImages.mockResolvedValue([]);
    uploadImageFile.mockResolvedValue({ url: '/api/public/media/covers/x/hero.png' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('goes to a container the media route actually serves', async () => {
    render(<ImageGalleryPage />);
    await upload([png()]);
    await waitFor(() => expect(uploadImageFile).toHaveBeenCalled());
    // `covers`, not `content`. This is the whole fix; if it moves again it has
    // to move to another container in PUBLIC_MEDIA_CONTAINERS.
    const [[uploadArgs]] = uploadImageFile.mock.calls;
    expect(uploadArgs.container).toBe('covers');
  });

  it('builds the path from the declared type, not the filename', async () => {
    // `.jfif` is what Windows writes for a JPEG saved from a browser. The
    // upload route requires the path's extension to agree with the content
    // type, so trusting the name made a perfectly valid file a 415 (#631).
    render(<ImageGalleryPage />);
    await upload([new File([new Uint8Array([1])], 'photo.jfif', { type: 'image/jpeg' })]);
    await waitFor(() => expect(uploadImageFile).toHaveBeenCalled());
    const [[args]] = uploadImageFile.mock.calls;
    expect(args.path.endsWith('.jpg')).toBe(true);
  });

  it('trusts the type over a filename that contradicts it', async () => {
    render(<ImageGalleryPage />);
    await upload([new File([new Uint8Array([1])], 'screenshot.jpg', { type: 'image/png' })]);
    await waitFor(() => expect(uploadImageFile).toHaveBeenCalled());
    const [[args]] = uploadImageFile.mock.calls;
    expect(args.path.endsWith('.png')).toBe(true);
  });

  it('records the URL the route returned, and the ref that can delete the blob', async () => {
    render(<ImageGalleryPage />);
    await upload([png()]);
    await waitFor(() => expect(recordCalls()).toHaveLength(1));
    const [[, body]] = recordCalls();
    expect(body.imageUrl).toBe('/api/public/media/covers/x/hero.png');
    // What the browser could measure travels with the record (ADR 0033): the
    // size is that of the file that was really uploaded, which is the copy
    // redrawn without camera details, not the file that was picked.
    const [[{ file: uploadedFile }]] = uploadImageFile.mock.calls;
    expect(uploadedFile.size).toBe(1);
    expect(body.bytes).toBe(uploadedFile.size);
    expect(body.format).toBe('png');
    // parseStorageRef splits on the first segment to find the blob to delete,
    // so the prefix has to be the container that was actually written.
    expect(body.storagePath.startsWith('covers/')).toBe(true);
  });

  it('creates no record when the route returns no URL', async () => {
    // The defect, reproduced: a private container answers 200 with url:''.
    // Persisting that is what made a stored image invisible everywhere.
    uploadImageFile.mockResolvedValue({ url: '', blobUrl: 'https://…/covers/x/hero.png' });
    render(<ImageGalleryPage />);
    await upload([png()]);
    await waitFor(() => expect(screen.getByText(/no public URL/i)).toBeInTheDocument());
    expect(recordCalls()).toHaveLength(0);
  });

  it('refuses a type the public container will not take, and names the file', async () => {
    render(<ImageGalleryPage />);
    await upload([svg()]);
    // SVG is a scriptable document; the route refuses it in any publicly
    // served container. Saying so here beats a 415 that names nothing.
    await waitFor(() => expect(screen.getByText(/logo\.svg/)).toBeInTheDocument());
    expect(uploadImageFile).not.toHaveBeenCalled();
    expect(recordCalls()).toHaveLength(0);
  });

  it('uploads the good files in a mixed batch and reports only the bad one', async () => {
    render(<ImageGalleryPage />);
    await upload([png(), svg()]);
    await waitFor(() => expect(recordCalls()).toHaveLength(1));
    expect(uploadImageFile).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/logo\.svg/)).toBeInTheDocument();
  });

  it('offers only the types the route accepts', async () => {
    render(<ImageGalleryPage />);
    openUploadPanel();
    const accept = document.querySelector('input[type="file"]').getAttribute('accept');
    expect(accept).not.toContain('image/*');
    expect(accept).toContain('image/png');
    expect(accept).not.toContain('svg');
  });
});

describe('the filter dropdowns', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    postJSON.mockResolvedValue({ items: [] });
    uploadImageFile.mockResolvedValue({ url: '/api/public/media/covers/x/hero.png' });
  });

  it('render the options derived from the loaded items', async () => {
    // The derivations moved to lib/imageGallery to get the component's exits
    // down. The move renamed the locals, and the three `<select>` blocks still
    // referred to the OLD names — which now resolve to the imported FUNCTIONS,
    // so `providerOptions.map` threw at render. Nothing in the suite noticed,
    // because nothing rendered a filter. This does.
    // `oracle` on purpose: the provider dropdown renders COMMON_PROVIDERS from
    // a static list and appends only the providers NOT in it, so a common one
    // would pass this test through the static path and prove nothing.
    queryGalleryImages.mockResolvedValue([
      { id: '1', provider: 'oracle', slot: 'hero', customTags: ['cloud'], folder: 'aws' },
    ]);
    render(<ImageGalleryPage />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'ORACLE' })).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'hero' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'cloud' })).toBeInTheDocument();
  });
});

// ── ADR 0033: bulk edits, states and the empty gallery ──────────────────────

const ITEMS = [
  {
    id: 'a',
    galleryCollection: 'generated_content_images',
    title: 'Alpha',
    imageUrl: '/api/public/media/covers/a.png',
    customTags: ['cloud'],
    folder: 'default',
    source: 'upload',
    usageCount: 0,
  },
  {
    id: 'b',
    galleryCollection: 'generated_content_images',
    title: 'Beta',
    imageUrl: '/api/public/media/covers/b.png',
    customTags: ['cloud', 'edge'],
    folder: 'default',
    source: 'ai-cover',
    promptSet: 'Azure Chibi',
    usageCount: 2,
  },
];

function bulkCalls() {
  return postJSON.mock.calls.filter(([route]) => route === 'cms/images/bulk');
}

describe('bulk actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    postJSON.mockResolvedValue({ success: true, updated: 2, failed: 0, results: [] });
    queryGalleryImages.mockResolvedValue(ITEMS);
  });

  it('a tag toggle sends add/remove for the whole selection, never the tag list', async () => {
    render(<ImageGalleryPage />);
    fireEvent.click(await screen.findByLabelText('Select Alpha'));
    fireEvent.click(screen.getByLabelText('Select Beta'));
    // `cloud` is on both, so the toggle REMOVES it; `edge` is on one, so it ADDS.
    fireEvent.click(screen.getByRole('button', { name: 'cloud' }));
    await waitFor(() => expect(bulkCalls()).toHaveLength(1));
    expect(bulkCalls()[0][1]).toMatchObject({
      action: 'tag',
      addTags: [],
      removeTags: ['cloud'],
      items: [
        { id: 'a', galleryCollection: 'generated_content_images' },
        { id: 'b', galleryCollection: 'generated_content_images' },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'edge' }));
    await waitFor(() => expect(bulkCalls()).toHaveLength(2));
    expect(bulkCalls()[1][1]).toMatchObject({ action: 'tag', addTags: ['edge'], removeTags: [] });
  });

  it('archive touches every selected image in one request', async () => {
    render(<ImageGalleryPage />);
    fireEvent.click(await screen.findByLabelText('Select Alpha'));
    fireEvent.click(screen.getByLabelText('Select Beta'));
    fireEvent.click(screen.getByRole('button', { name: /archive 2/i }));
    await waitFor(() => expect(bulkCalls()).toHaveLength(1));
    expect(bulkCalls()[0][1].action).toBe('archive');
    expect(bulkCalls()[0][1].items).toHaveLength(2);
  });

  /** Select both pictures and confirm the first "Delete permanently" box. */
  async function deleteBoth() {
    render(<ImageGalleryPage />);
    fireEvent.click(await screen.findByLabelText('Select Alpha'));
    fireEvent.click(screen.getByLabelText('Select Beta'));
    fireEvent.click(screen.getByRole('button', { name: /delete permanently/i }));
    const first = await screen.findByRole('dialog', { name: /delete 2 images permanently/i });
    fireEvent.click(within(first).getByRole('button', { name: 'Delete permanently' }));
  }
  const usedBeta = {
    id: 'b',
    ok: false,
    status: 409,
    error: 'This image is still shown on 1 page.',
    inUse: true,
    usageCount: 1,
    usedBy: [{ id: 'page-1', title: 'A made-up article', status: 'published', field: 'hero' }],
  };

  it('deletes what nothing uses, then asks about the pictures still in use', async () => {
    postJSON.mockResolvedValueOnce({ results: [{ id: 'a', ok: true }, usedBeta] });
    await deleteBoth();
    const box = await screen.findByRole('dialog', { name: '1 picture is still in use' });
    expect(bulkCalls()[0][1]).not.toHaveProperty('force');
    expect(box).toHaveTextContent('Beta');
    expect(box).toHaveTextContent('Used by: A made-up article (published)');
    expect(box).not.toHaveTextContent('Alpha');

    postJSON.mockResolvedValueOnce({ results: [{ id: 'b', ok: true }] });
    fireEvent.click(within(box).getByRole('button', { name: 'Delete it too' }));
    await waitFor(() => expect(bulkCalls()).toHaveLength(2));
    expect(bulkCalls()[1][1]).toEqual({
      action: 'delete',
      force: true,
      items: [{ id: 'b', galleryCollection: 'generated_content_images' }],
    });
    expect(await screen.findByText('2 images deleted permanently.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('still says what failed first, after the second box is confirmed', async () => {
    postJSON.mockResolvedValueOnce({
      results: [{ id: 'a', ok: false, error: 'not found' }, usedBeta],
    });
    await deleteBoth();
    const box = await screen.findByRole('dialog', { name: '1 picture is still in use' });
    postJSON.mockResolvedValueOnce({ results: [{ id: 'b', ok: true }] });
    fireEvent.click(within(box).getByRole('button', { name: 'Delete it too' }));
    const said = await screen.findByText('1 image deleted permanently. 1 failed: not found.');
    expect(said.className).toContain('text-warn');
  });

  it('keeping them sends nothing more, and leaves them selected', async () => {
    postJSON.mockResolvedValueOnce({ results: [{ id: 'a', ok: true }, usedBeta] });
    await deleteBoth();
    const box = await screen.findByRole('dialog', { name: '1 picture is still in use' });
    fireEvent.click(within(box).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bulkCalls()).toHaveLength(1);
    const said = screen.getByText('1 image deleted permanently. 1 not deleted: still in use.');
    expect(said.className).toContain('text-warn');
    expect(screen.getByLabelText('Select Beta')).toBeChecked();
    expect(screen.getByLabelText('Select Alpha')).not.toBeChecked();
  });

  it('says why a delete failed, with no second box', async () => {
    postJSON.mockResolvedValueOnce({
      results: [
        { id: 'a', ok: false, error: 'failed (500)' },
        { id: 'b', ok: true },
      ],
    });
    await deleteBoth();
    expect(
      await screen.findByText('1 image deleted permanently. 1 failed: failed (500).')
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Select Alpha')).toBeChecked();
  });

  it('shows the set an image came from on its tile', async () => {
    render(<ImageGalleryPage />);
    // The set's name opens that set on Image Prompts.
    expect(await screen.findByRole('link', { name: 'Set: Azure Chibi' })).toHaveAttribute(
      'href',
      '/admin/image-prompts?set=Azure%20Chibi'
    );
    expect(screen.getByText('Used in 2')).toBeInTheDocument();
  });
});

describe('an empty gallery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    postJSON.mockResolvedValue({ items: [] });
    queryGalleryImages.mockResolvedValue([]);
  });

  it('says it is empty and where images come from, not that nothing was generated', async () => {
    render(<ImageGalleryPage />);
    expect(await screen.findByText('No images yet')).toBeInTheDocument();
    expect(screen.queryByText(/no generated images/i)).not.toBeInTheDocument();
  });
});
