/**
 * The "Add a block" dialog (ADR 0033: "an issue can pull a chosen article";
 * the shared picker since #1984). What must hold:
 *
 *   - a block typed by hand needs no pick and no request, refuses a link
 *     that is not https, and lands in the section chosen;
 *   - the Pick button lists the live pieces with their summaries through the
 *     shared picker; a pick fills the link, and the title and the summary
 *     where the owner has not typed their own;
 *   - what the owner typed is never replaced by a pick, and the line under
 *     Link says what was filled and what was left;
 *   - that line describes the Pick button, so a screen reader reads it when
 *     focus comes back from the list;
 *   - the block of a picked piece carries the piece's id and its label, for
 *     as long as the link is still that piece's;
 *   - a piece whose link is not https cannot be picked, and says why;
 *   - the image goes with the block exactly as the gallery stores it, which
 *     is what the dialog has always sent;
 *   - the image gallery opens in a dialog of its own, so Enter in its search
 *     box cannot send this form.
 *
 * The rules themselves are tested in manualBlockForm.test.js.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const getJSON = vi.fn();
const loadGalleryItems = vi.fn();
// Only the calls to the server are replaced: the picker, its buttons and the
// gallery are the real ones.
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: (...args) => loadGalleryItems(...args),
  getSourceLabel: () => 'Uploaded',
}));
// As on the live site, where the API has an address of its own: a stored
// path gets that address in front, and anything else is left as it is.
const API = 'https://api.example.com';
vi.mock('@/lib/functionsBase', () => ({
  resolveMediaUrl: (url) => (String(url).startsWith('/api/') ? `${API}${url}` : url),
}));

const { default: ManualBlockDialog, NEW_SECTION } = await import('./ManualBlockDialog');
const { NOT_HTTPS } = await import('./manualBlockForm');
const { addItemToSections, toSectionsPayload } = await import('./SectionEditor');

const SUMMARY = 'What the first example piece is about.';
const PIECE = {
  id: 'piece-1',
  title: 'Example piece one',
  date: '2026-08-14',
  url: 'https://example.com/pieces/one',
  technology: 'Azure',
  summary: SUMMARY,
};
const HTTP_PIECE = {
  id: 'piece-2',
  title: 'Example piece two',
  date: '2026-09-01',
  url: 'http://example.com/pieces/two',
  technology: '',
  summary: 'An older page.',
};
const NO_LINK_PIECE = {
  id: 'piece-3',
  title: 'Example piece three',
  date: null,
  url: null,
  technology: '',
  summary: '',
};
// As a server from before extra fields answers: no `summary` on the row at all.
const OLDER_SERVER_PIECE = {
  id: 'piece-4',
  title: 'Example piece four',
  date: '2026-09-03',
  url: 'https://example.com/pieces/four',
  technology: 'Aws',
};
const FIFTH_PIECE = {
  id: 'piece-5',
  title: 'Example piece five',
  date: '2026-09-04',
  url: 'https://example.com/pieces/five',
  technology: '',
  summary: 'What the fifth example piece is about.',
};
const PIECES = [PIECE, HTTP_PIECE, NO_LINK_PIECE, FIFTH_PIECE];

const STORED_IMAGE = '/api/public/media/covers/an-image.png';
const IMAGE = { id: 'image-1', title: 'Example Image', imageUrl: STORED_IMAGE };

const PICK = 'Pick a live piece';
const PICK_IMAGE = 'Pick an image';
const block = () => within(screen.getByRole('dialog', { name: 'Add a block' }));
const picker = () => within(screen.getByRole('dialog', { name: PICK }));
const gallery = () => within(screen.getByRole('dialog', { name: PICK_IMAGE }));
const pieceRow = (title) => picker().findByRole('button', { name: new RegExp(`^${title}`) });
const box = (name) => block().getByRole('textbox', { name });
const pickButton = () => block().getByRole('button', { name: PICK });
const note = () => block().getByRole('status');

function renderDialog(sections = [{ id: 'articles', title: 'New' }]) {
  const onAdd = vi.fn();
  const onClose = vi.fn();
  render(<ManualBlockDialog sections={sections} onAdd={onAdd} onClose={onClose} />);
  return { onAdd, onClose };
}

/** Press the Pick button beside Link and wait for the list of live pieces. */
async function openPieces() {
  fireEvent.click(pickButton());
  await screen.findByRole('dialog', { name: PICK });
}

const listIsClosed = () =>
  waitFor(() => expect(screen.queryByRole('dialog', { name: PICK })).not.toBeInTheDocument());

/** Open the list, press one piece and wait for the list to close. */
async function pickPiece(title) {
  await openPieces();
  fireEvent.click(await pieceRow(title));
  await listIsClosed();
}

const type = (name, value) => fireEvent.change(box(name), { target: { value } });
const useBlock = () => fireEvent.click(block().getByRole('button', { name: 'Use this block' }));

/**
 * What a browser does when Enter is pressed in a text box: it sends the form
 * the box belongs to, when it belongs to one.
 */
function pressEnterIn(field) {
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  field.form?.requestSubmit();
}

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({ rows: PIECES, total: PIECES.length, technologies: [] });
  loadGalleryItems.mockReset().mockResolvedValue([IMAGE]);
});

describe('addItemToSections', () => {
  it('appends to an existing section, or creates a manual section whose payload carries its title', () => {
    const stored = [{ id: 'articles', title: 'New', items: [{ title: 'A', url: 'https://x/a' }] }];
    const item = { manual: true, title: 'B', url: 'https://x/b' };
    expect(addItemToSections(stored, 'articles', null, item)[0].items).toHaveLength(2);
    const created = addItemToSections(stored, NEW_SECTION.id, NEW_SECTION.title, item);
    expect(created[1]).toEqual({
      id: 'manual-editor',
      title: 'From the editor',
      manual: true,
      items: [item],
    });
    expect(toSectionsPayload(created)).toEqual([
      { id: 'articles', items: stored[0].items },
      { id: 'manual-editor', title: 'From the editor', items: [item] },
    ]);
  });
});

describe('a block typed by hand', () => {
  it('needs an https link, then lands in the section, and asks the server for nothing', async () => {
    const { onAdd, onClose } = renderDialog();
    type('Title', 'Our webinar');
    type('Link', 'http://insecure.example.com');
    useBlock();
    const alert = await block().findByRole('alert');
    expect(alert).toHaveTextContent('The link must start with https://.');
    // The Link box cannot take a path on the site, so the message offers none.
    expect(alert).not.toHaveTextContent(/site path/);
    expect(onAdd).not.toHaveBeenCalled();
    type('Link', 'https://hybridcloudworks.com/webinar');
    useBlock();
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith('articles', null, {
        manual: true,
        title: 'Our webinar',
        url: 'https://hybridcloudworks.com/webinar',
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    // No pick, no request: the list of pieces is read only when Pick is pressed.
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('lands in a new "From the editor" section when that is the section chosen', () => {
    const { onAdd } = renderDialog();
    fireEvent.change(block().getByRole('combobox', { name: 'Section' }), {
      target: { value: NEW_SECTION.id },
    });
    type('Title', 'Our webinar');
    type('Link', 'https://example.com/webinar');
    type('Summary (optional)', 'An hour on landing zones.');
    useBlock();
    expect(onAdd).toHaveBeenCalledWith(NEW_SECTION.id, NEW_SECTION.title, {
      manual: true,
      title: 'Our webinar',
      url: 'https://example.com/webinar',
      summary: 'An hour on landing zones.',
    });
  });

  it('names every box and button for a screen reader', () => {
    renderDialog();
    for (const name of ['Title', 'Link', 'Summary (optional)']) expect(box(name)).toBeVisible();
    // By the label on screen alone: the Link box had an aria-label only
    // because the shared text box used to name itself "https://" (#1958).
    expect(box('Link')).toHaveAttribute('placeholder', 'https://');
    expect(box('Link')).not.toHaveAttribute('aria-label');
    expect(pickButton()).toHaveTextContent('Pick');
    const image = within(block().getByRole('group', { name: 'Image (optional)' }));
    expect(image.getByRole('button', { name: PICK_IMAGE })).toBeVisible();
  });
});

describe('picking a live piece', () => {
  it('asks the shared list for live pieces with their summaries, once, when Pick is pressed', async () => {
    renderDialog();
    expect(getJSON).not.toHaveBeenCalled();
    await openPieces();
    await pieceRow('Example piece one');
    expect(getJSON.mock.calls).toEqual([['cms/records/content?limit=50&fields=summary']]);
  });

  it('shows each piece’s summary under its title, and says the search looks in summaries too', async () => {
    renderDialog();
    await openPieces();
    const row = await pieceRow('Example piece one');
    expect(within(row).getByText(SUMMARY)).toBeInTheDocument();
    // The summary is the row's description, not part of its name.
    expect(row).toHaveAccessibleName('Example piece one 2026-08-14 · Azure');
    expect(row).toHaveAccessibleDescription(SUMMARY);
    expect(
      picker().getByRole('searchbox', { name: 'Search titles and summaries' })
    ).toBeInTheDocument();
  });

  it('fills empty boxes: the link, the title and the summary, and the block carries the piece’s id and label', async () => {
    const { onAdd } = renderDialog();
    await pickPiece('Example piece one');
    expect(box('Title')).toHaveValue('Example piece one');
    expect(box('Link')).toHaveValue('https://example.com/pieces/one');
    expect(box('Summary (optional)')).toHaveValue(SUMMARY);
    expect(note()).toHaveTextContent(
      'Filled from a live piece: link, title, summary. Label: Azure.'
    );
    // Nothing is added until the owner says so.
    expect(onAdd).not.toHaveBeenCalled();
    useBlock();
    expect(onAdd).toHaveBeenCalledWith('articles', null, {
      manual: true,
      title: 'Example piece one',
      url: 'https://example.com/pieces/one',
      summary: SUMMARY,
      label: 'Azure',
      contentId: 'piece-1',
    });
  });

  it('does not replace a title and a summary the owner typed, and says what it left', async () => {
    const { onAdd } = renderDialog();
    type('Title', 'My own title');
    type('Summary (optional)', 'My own words');
    await pickPiece('Example piece one');
    expect(box('Title')).toHaveValue('My own title');
    expect(box('Summary (optional)')).toHaveValue('My own words');
    expect(box('Link')).toHaveValue('https://example.com/pieces/one');
    expect(note()).toHaveTextContent(
      'Filled from a live piece: link. Left as you had it: title, summary. Label: Azure.'
    );
    useBlock();
    expect(onAdd).toHaveBeenCalledWith('articles', null, {
      manual: true,
      title: 'My own title',
      url: 'https://example.com/pieces/one',
      summary: 'My own words',
      label: 'Azure',
      contentId: 'piece-1',
    });
  });

  it('replaces what a first pick wrote when a second piece is picked', async () => {
    renderDialog();
    await pickPiece('Example piece one');
    await pickPiece('Example piece five');
    expect(box('Title')).toHaveValue('Example piece five');
    expect(box('Link')).toHaveValue('https://example.com/pieces/five');
    expect(box('Summary (optional)')).toHaveValue('What the fifth example piece is about.');
  });

  it('keeps a box the owner changed after a first pick when a second piece is picked', async () => {
    renderDialog();
    await pickPiece('Example piece one');
    type('Summary (optional)', `${SUMMARY} And more.`);
    await pickPiece('Example piece five');
    expect(box('Summary (optional)')).toHaveValue(`${SUMMARY} And more.`);
    // The title was not touched, so it follows the piece.
    expect(box('Title')).toHaveValue('Example piece five');
    expect(note()).toHaveTextContent(
      'Filled from a live piece: link, title. Left as you had it: summary.'
    );
  });

  it('returns focus to the Pick button, which is described by the line that says what was filled', async () => {
    renderDialog();
    // Before any pick the line is there, empty, and the button points at it.
    expect(note()).toBeEmptyDOMElement();
    expect(pickButton()).toHaveAttribute('aria-describedby', note().id);
    await pickPiece('Example piece one');
    await waitFor(() => expect(pickButton()).toHaveFocus());
    expect(pickButton()).toHaveAccessibleDescription(
      'Filled from a live piece: link, title, summary. Label: Azure.'
    );
    expect(pickButton()).toHaveAccessibleName(PICK);
  });

  it('shows a piece whose link is http:// or missing as one that cannot be picked, and says why', async () => {
    renderDialog();
    await openPieces();
    for (const title of ['Example piece two', 'Example piece three']) {
      const refused = await pieceRow(title);
      expect(refused).toHaveAttribute('aria-disabled', 'true');
      expect(refused).toHaveAccessibleName(new RegExp(`${NOT_HTTPS}$`));
      fireEvent.click(refused);
    }
    // Still open, nothing filled, and the count says how many and why.
    expect(picker().getByRole('status')).toHaveTextContent(`2 available · 2 ${NOT_HTTPS}`);
    fireEvent.keyDown(screen.getByRole('dialog', { name: PICK }), { key: 'Escape' });
    await listIsClosed();
    expect(box('Title')).toHaveValue('');
    expect(box('Link')).toHaveValue('');
  });

  it('still fills the title and the link from a server that sends no summary, and shows the label as the admin does', async () => {
    getJSON.mockResolvedValue({ rows: [OLDER_SERVER_PIECE], total: 1, technologies: [] });
    const { onAdd } = renderDialog();
    type('Summary (optional)', 'My own words');
    await pickPiece('Example piece four');
    expect(box('Title')).toHaveValue('Example piece four');
    expect(box('Link')).toHaveValue('https://example.com/pieces/four');
    expect(box('Summary (optional)')).toHaveValue('My own words');
    // 'Aws' is what is stored and sent; 'AWS' is how the admin shows it.
    expect(note()).toHaveTextContent(
      'Filled from a live piece: link, title. Left as you had it: summary. Label: AWS.'
    );
    useBlock();
    const [[, , added]] = onAdd.mock.calls;
    expect(added).toEqual({
      manual: true,
      title: 'Example piece four',
      url: 'https://example.com/pieces/four',
      summary: 'My own words',
      label: 'Aws',
      contentId: 'piece-4',
    });
    expect(Object.values(added)).not.toContain(undefined);
  });

  it('drops the piece’s id and label, and the line under Link, once the link is changed', async () => {
    const { onAdd } = renderDialog();
    await pickPiece('Example piece one');
    type('Title', 'My own title');
    type('Link', 'https://example.com/elsewhere');
    expect(note()).toBeEmptyDOMElement();
    useBlock();
    expect(onAdd).toHaveBeenCalledWith('articles', null, {
      manual: true,
      title: 'My own title',
      url: 'https://example.com/elsewhere',
      summary: SUMMARY,
    });
  });

  it('says the list could not be read, and the block can still be typed', async () => {
    getJSON.mockRejectedValue(new Error('the service is busy'));
    const { onAdd } = renderDialog();
    await openPieces();
    expect(await picker().findByRole('alert')).toHaveTextContent(
      'Could not read the list: could not reach the server.'
    );
    fireEvent.click(picker().getByRole('button', { name: 'Close' }));
    await listIsClosed();
    type('Title', 'Our webinar');
    type('Link', 'https://example.com/webinar');
    useBlock();
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe('the image', () => {
  /** A form that is ready to be sent, so a stray submit would add the block. */
  function fillBlock() {
    type('Title', 'Our webinar');
    type('Link', 'https://example.com/webinar');
  }

  const galleryIsClosed = () =>
    waitFor(() =>
      expect(screen.queryByRole('dialog', { name: PICK_IMAGE })).not.toBeInTheDocument()
    );

  /** Press the image's Pick button, wait for the gallery, and answer its one picture's button. */
  async function openGallery() {
    fireEvent.click(block().getByRole('button', { name: PICK_IMAGE }));
    await screen.findByRole('dialog', { name: PICK_IMAGE });
    return gallery().findByRole('button', { name: /Use image/ });
  }

  it('is picked from the Image Gallery in a dialog of its own, shown, and goes with the block as the gallery stores it', async () => {
    const { onAdd } = renderDialog();
    fillBlock();
    const useImage = await openGallery();
    // Every picture in the gallery is on offer, and the dialog does not
    // speak of a box to type in, because the image has none.
    expect(loadGalleryItems).toHaveBeenCalledWith({ q: '', provider: undefined, limit: 48 });
    expect(gallery().queryByText(/type or paste/)).not.toBeInTheDocument();
    fireEvent.click(useImage);
    await galleryIsClosed();
    expect(block().getByRole('button', { name: 'Remove image' })).toBeVisible();
    // The Pick button is still there, with focus back on it, so another
    // picture can be chosen without taking this one away first.
    await waitFor(() => expect(block().getByRole('button', { name: PICK_IMAGE })).toHaveFocus());
    // The picture chosen is shown, from the address the API serves it on.
    expect(
      block().getByRole('group', { name: 'Image (optional)' }).querySelector('img')
    ).toHaveAttribute('src', `${API}${STORED_IMAGE}`);
    expect(onAdd).not.toHaveBeenCalled();
    useBlock();
    // The stored path, unchanged: exactly what this dialog sent before the
    // shared button, and what the server is known to take and show.
    expect(onAdd).toHaveBeenCalledWith('articles', null, {
      manual: true,
      title: 'Our webinar',
      url: 'https://example.com/webinar',
      imageUrl: STORED_IMAGE,
    });
  });

  it('can be taken away again, and then no image goes with the block', async () => {
    const { onAdd } = renderDialog();
    fillBlock();
    fireEvent.click(await openGallery());
    await galleryIsClosed();
    fireEvent.click(block().getByRole('button', { name: 'Remove image' }));
    expect(block().queryByRole('button', { name: 'Remove image' })).not.toBeInTheDocument();
    expect(block().getByRole('button', { name: PICK_IMAGE })).toBeVisible();
    useBlock();
    expect(onAdd.mock.calls[0][2]).not.toHaveProperty('imageUrl');
  });

  it('does not send the form when Enter is pressed in the gallery’s search box', async () => {
    const { onAdd, onClose } = renderDialog();
    fillBlock();
    await openGallery();
    const search = gallery().getByRole('textbox', { name: 'Search the image gallery' });
    // The gallery is drawn outside the form, so its search box belongs to none.
    expect(search.form).toBeNull();
    expect(screen.getByRole('dialog', { name: PICK_IMAGE }).closest('form')).toBeNull();
    pressEnterIn(search);
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // The gallery is still open, ready for the search.
    expect(screen.getByRole('dialog', { name: PICK_IMAGE })).toBeInTheDocument();
  });

  it('does not send the form when Enter is pressed in the search box of the list of pieces either', async () => {
    const { onAdd } = renderDialog();
    fillBlock();
    await openPieces();
    const search = picker().getByRole('searchbox');
    expect(search.form).toBeNull();
    pressEnterIn(search);
    expect(onAdd).not.toHaveBeenCalled();
  });
});
