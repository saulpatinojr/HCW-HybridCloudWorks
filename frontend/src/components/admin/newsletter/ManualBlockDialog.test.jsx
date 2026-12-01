/**
 * Manual blocks (ADR 0033: "an issue can pull a chosen article"; the shared
 * picker since #1984). What must hold:
 *
 *   - a block typed by hand needs no pick and no request, refuses a link
 *     that is not https, and lands in the section chosen;
 *   - the Pick button lists the live pieces with their summaries through the
 *     shared picker, and a pick fills the title, the link and the summary;
 *   - the block of a picked piece carries the piece's id and its label, for
 *     as long as the link is still that piece's;
 *   - a piece whose link is not https cannot be picked, and says why;
 *   - a row with no summary (an older server sends none) fills the rest and
 *     leaves the summary box alone, and nothing is ever filled with
 *     "undefined";
 *   - the image gallery opens in a dialog of its own, so Enter in its search
 *     box cannot send this form.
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
vi.mock('@/lib/functionsBase', () => ({ resolveMediaUrl: (url) => url }));

const {
  default: ManualBlockDialog,
  NEW_SECTION,
  NOT_HTTPS,
  blockError,
  blockFromForm,
  formWithPickedPiece,
  pickStillHolds,
  pieceBlocker,
} = await import('./ManualBlockDialog');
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
const PIECES = [PIECE, HTTP_PIECE, NO_LINK_PIECE];

const IMAGE = {
  id: 'image-1',
  title: 'Example Image',
  imageUrl: '/api/public/media/covers/an-image.png',
};

const EMPTY = { title: '', url: '', summary: '', imageUrl: '', pick: null };

const PICK = 'Pick a live piece';
const PICK_IMAGE = 'Pick an image';
const block = () => within(screen.getByRole('dialog', { name: 'Add a block' }));
const picker = () => within(screen.getByRole('dialog', { name: PICK }));
const gallery = () => within(screen.getByRole('dialog', { name: PICK_IMAGE }));
const pieceRow = (title) => picker().findByRole('button', { name: new RegExp(`^${title}`) });
const box = (name) => block().getByRole('textbox', { name });

function renderDialog(sections = [{ id: 'articles', title: 'New' }]) {
  const onAdd = vi.fn();
  const onClose = vi.fn();
  render(<ManualBlockDialog sections={sections} onAdd={onAdd} onClose={onClose} />);
  return { onAdd, onClose };
}

/** Press the Pick button beside Link and wait for the list of live pieces. */
async function openPieces() {
  fireEvent.click(block().getByRole('button', { name: PICK }));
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

describe('pieceBlocker: which live pieces can be a block', () => {
  it('lets a piece with an https link through', () => {
    expect(pieceBlocker(PIECE)).toBe('');
    expect(pieceBlocker({ ...PIECE, url: 'HTTPS://example.com/pieces/one' })).toBe('');
  });

  it('refuses a piece whose link is http://, missing, or not a whole address, and says why', () => {
    for (const url of ['http://example.com/pieces/two', null, undefined, '', '/pieces/a-path']) {
      expect(pieceBlocker({ ...PIECE, url }), String(url)).toBe(NOT_HTTPS);
    }
  });
});

describe('formWithPickedPiece: what a pick fills', () => {
  it('fills the title, the link and the summary, and notes the piece’s id and label', () => {
    expect(formWithPickedPiece(EMPTY, PIECE)).toEqual({
      title: 'Example piece one',
      url: 'https://example.com/pieces/one',
      summary: SUMMARY,
      imageUrl: '',
      pick: {
        contentId: 'piece-1',
        url: 'https://example.com/pieces/one',
        label: 'Azure',
        title: 'Example piece one',
        summary: SUMMARY,
      },
    });
  });

  it('cuts the title, the summary and the label at the lengths a block keeps', () => {
    const long = formWithPickedPiece(EMPTY, {
      ...PIECE,
      title: 'T'.repeat(200),
      summary: 'S'.repeat(300),
      technology: 'L'.repeat(60),
    });
    expect(long.title).toHaveLength(160);
    expect(long.summary).toHaveLength(280);
    expect(long.pick.label).toHaveLength(40);
  });

  it('leaves the summary the owner typed when the row carries none, and never writes "undefined"', () => {
    const typed = { ...EMPTY, summary: 'My own words' };
    const after = formWithPickedPiece(typed, OLDER_SERVER_PIECE);
    expect(after.summary).toBe('My own words');
    expect(after.title).toBe('Example piece four');
    expect(after.url).toBe('https://example.com/pieces/four');
    // Every box holds text, and the block built from it has no empty value.
    for (const name of ['title', 'url', 'summary', 'imageUrl']) {
      expect(typeof after[name], name).toBe('string');
    }
    expect(Object.values(blockFromForm(after))).not.toContain(undefined);
    expect(JSON.stringify(after)).not.toContain('undefined');
  });

  it('leaves an empty summary box empty for a row that carries no summary', () => {
    expect(formWithPickedPiece(EMPTY, OLDER_SERVER_PIECE).summary).toBe('');
  });

  it('does not leave the first piece’s summary beside a second piece that has none', () => {
    const first = formWithPickedPiece(EMPTY, PIECE);
    const second = formWithPickedPiece(first, OLDER_SERVER_PIECE);
    expect(second.summary).toBe('');
    expect(second.title).toBe('Example piece four');
  });

  it('does not write the server’s stand-in name for a piece with no title of its own', () => {
    const untitled = { ...PIECE, id: 'piece-9', title: 'Article piece-9' };
    expect(formWithPickedPiece(EMPTY, untitled).title).toBe('');
    // What the owner had typed stays.
    expect(formWithPickedPiece({ ...EMPTY, title: 'My title' }, untitled).title).toBe('My title');
  });

  it('keeps the image the owner had already chosen', () => {
    const withImage = { ...EMPTY, imageUrl: IMAGE.imageUrl };
    expect(formWithPickedPiece(withImage, PIECE).imageUrl).toBe(IMAGE.imageUrl);
  });
});

describe('blockFromForm and blockError: the block that is added', () => {
  it('is only a title and a link for a block typed by hand', () => {
    const typed = { ...EMPTY, title: ' Example block ', url: ' https://example.com/a-block ' };
    expect(blockFromForm(typed)).toEqual({
      manual: true,
      title: 'Example block',
      url: 'https://example.com/a-block',
    });
  });

  it('carries the picked piece’s id and label while the link is still that piece’s', () => {
    const picked = formWithPickedPiece(EMPTY, PIECE);
    expect(pickStillHolds(picked)).toBe(true);
    expect(blockFromForm(picked)).toEqual({
      manual: true,
      title: 'Example piece one',
      url: 'https://example.com/pieces/one',
      summary: SUMMARY,
      label: 'Azure',
      contentId: 'piece-1',
    });
  });

  it('leaves out the label of a piece that names no technology', () => {
    const picked = formWithPickedPiece(EMPTY, { ...PIECE, technology: '' });
    expect(blockFromForm(picked)).not.toHaveProperty('label');
    expect(blockFromForm(picked).contentId).toBe('piece-1');
  });

  it('carries neither once the owner changes the link: the block is then the owner’s own', () => {
    const changed = { ...formWithPickedPiece(EMPTY, PIECE), url: 'https://example.com/elsewhere' };
    expect(pickStillHolds(changed)).toBe(false);
    const built = blockFromForm(changed);
    expect(built).not.toHaveProperty('contentId');
    expect(built).not.toHaveProperty('label');
    expect(built.url).toBe('https://example.com/elsewhere');
  });

  it('keeps the piece’s id when only the title or the summary was reworded', () => {
    const reworded = { ...formWithPickedPiece(EMPTY, PIECE), title: 'My own title', summary: '' };
    expect(blockFromForm(reworded)).toEqual({
      manual: true,
      title: 'My own title',
      url: 'https://example.com/pieces/one',
      label: 'Azure',
      contentId: 'piece-1',
    });
  });

  it('asks for a title, and for a link that is https or a path on the site', () => {
    expect(blockError({ ...EMPTY, url: 'https://example.com' })).toMatch(/title/);
    expect(blockError({ ...EMPTY, title: 'A', url: 'http://example.com' })).toMatch(/https/);
    expect(blockError({ ...EMPTY, title: 'A', url: 'https://example.com' })).toBe('');
    expect(blockError({ ...EMPTY, title: 'A', url: '/a-path' })).toBe('');
  });
});

describe('a block typed by hand', () => {
  it('needs an https link, then lands in the section, and asks the server for nothing', async () => {
    const { onAdd, onClose } = renderDialog();
    type('Title', 'Our webinar');
    type('Link', 'http://insecure.example.com');
    useBlock();
    expect(await block().findByRole('alert')).toHaveTextContent(/https/);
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
    expect(block().getByRole('button', { name: PICK })).toHaveTextContent('Pick');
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
    expect(
      picker().getByRole('searchbox', { name: 'Search titles and summaries' })
    ).toBeInTheDocument();
  });

  it('fills the title, the link and the summary, and the block carries the piece’s id and label', async () => {
    const { onAdd } = renderDialog();
    await pickPiece('Example piece one');
    expect(box('Title')).toHaveValue('Example piece one');
    expect(box('Link')).toHaveValue('https://example.com/pieces/one');
    expect(box('Summary (optional)')).toHaveValue(SUMMARY);
    expect(block().getByRole('status')).toHaveTextContent('A live piece, labelled Azure');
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

  it('returns focus to the Pick button when the list closes', async () => {
    renderDialog();
    await pickPiece('Example piece one');
    await waitFor(() => expect(block().getByRole('button', { name: PICK })).toHaveFocus());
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
    expect(picker().getByRole('status')).toHaveTextContent(`1 available · 2 ${NOT_HTTPS}`);
    fireEvent.keyDown(screen.getByRole('dialog', { name: PICK }), { key: 'Escape' });
    await listIsClosed();
    expect(box('Title')).toHaveValue('');
    expect(box('Link')).toHaveValue('');
  });

  it('still fills the title and the link from a server that sends no summary, and leaves the summary box as typed', async () => {
    getJSON.mockResolvedValue({ rows: [OLDER_SERVER_PIECE], total: 1, technologies: [] });
    const { onAdd } = renderDialog();
    type('Summary (optional)', 'My own words');
    await pickPiece('Example piece four');
    expect(box('Title')).toHaveValue('Example piece four');
    expect(box('Link')).toHaveValue('https://example.com/pieces/four');
    expect(box('Summary (optional)')).toHaveValue('My own words');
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

  it('lets every box be typed in after a pick, and drops the piece’s id and label once the link is changed', async () => {
    const { onAdd } = renderDialog();
    await pickPiece('Example piece one');
    type('Title', 'My own title');
    type('Link', 'https://example.com/elsewhere');
    expect(block().getByRole('status')).toBeEmptyDOMElement();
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
      'Could not read the list: the service is busy'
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

  it('is picked from the Image Gallery in a dialog of its own, shown, and goes with the block', async () => {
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
    expect(onAdd).not.toHaveBeenCalled();
    useBlock();
    expect(onAdd).toHaveBeenCalledWith('articles', null, {
      manual: true,
      title: 'Our webinar',
      url: 'https://example.com/webinar',
      imageUrl: IMAGE.imageUrl,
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
