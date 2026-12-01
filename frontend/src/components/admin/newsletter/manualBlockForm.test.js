/**
 * The "Add a block" form's rules (#1984). What must hold:
 *
 *   - a pick always writes the link, and writes the title and the summary
 *     only into a box that is empty or still holds what an earlier pick
 *     wrote: what the owner typed is never replaced;
 *   - the line under Link says what was filled and what was left;
 *   - a piece whose link is not https cannot be picked;
 *   - the block of a picked piece carries the piece's id and label only
 *     while the link is still that piece's;
 *   - a row with no summary (an older server sends none) never writes
 *     "undefined" anywhere.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));

const {
  BLOCK_LIMITS,
  EMPTY_BLOCK_FORM,
  NOT_HTTPS,
  PIECE_FIELDS,
  blockError,
  blockFormWithPickedPiece,
  blockFormWithTypedText,
  blockFromForm,
  blockPickNote,
  pickStillHolds,
  pieceBlocker,
} = await import('./manualBlockForm');

const SUMMARY = 'What the first example piece is about.';
const PIECE = {
  id: 'piece-1',
  title: 'Example piece one',
  date: '2026-08-14',
  url: 'https://example.com/pieces/one',
  technology: 'Azure',
  summary: SUMMARY,
};
const SECOND_PIECE = {
  id: 'piece-2',
  title: 'Example piece two',
  date: '2026-09-01',
  url: 'https://example.com/pieces/two',
  technology: 'Aws',
  summary: 'What the second example piece is about.',
};
// As a server from before extra fields answers: no `summary` on the row at all.
const OLDER_SERVER_PIECE = {
  id: 'piece-4',
  title: 'Example piece four',
  date: '2026-09-03',
  url: 'https://example.com/pieces/four',
  technology: '',
};
const IMAGE = '/api/public/media/covers/an-image.png';

const EMPTY = EMPTY_BLOCK_FORM;
const pick = (form, row) => blockFormWithPickedPiece(form, row);
const type = (form, name, value) => blockFormWithTypedText(form, name, value);

describe('pieceBlocker: which live pieces can be a block', () => {
  it('asks the server for the summary and nothing else', () => {
    expect(PIECE_FIELDS).toEqual(['summary']);
  });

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

describe('blockFormWithPickedPiece: a pick into empty boxes', () => {
  it('fills the link, the title and the summary, and notes the piece’s id, label and what it wrote', () => {
    expect(pick(EMPTY, PIECE)).toEqual({
      title: 'Example piece one',
      url: 'https://example.com/pieces/one',
      summary: SUMMARY,
      imageUrl: '',
      pick: {
        contentId: 'piece-1',
        url: 'https://example.com/pieces/one',
        label: 'Azure',
        wrote: { title: 'Example piece one', summary: SUMMARY },
        note: 'Filled from a live piece: link, title, summary.',
      },
    });
  });

  it('cuts the title, the summary and the label at the lengths a block keeps', () => {
    const long = pick(EMPTY, {
      ...PIECE,
      title: 'T'.repeat(200),
      summary: 'S'.repeat(300),
      technology: 'L'.repeat(60),
    });
    expect(long.title).toHaveLength(BLOCK_LIMITS.title);
    expect(long.summary).toHaveLength(BLOCK_LIMITS.summary);
    expect(long.pick.label).toHaveLength(BLOCK_LIMITS.label);
  });

  it('does not write the server’s stand-in name for a piece with no title of its own', () => {
    const untitled = { ...PIECE, id: 'piece-9', title: 'Article piece-9' };
    const after = pick(EMPTY, untitled);
    expect(after.title).toBe('');
    expect(after.pick.note).toBe('Filled from a live piece: link, summary.');
  });

  it('keeps the image the owner had already chosen', () => {
    expect(pick({ ...EMPTY, imageUrl: IMAGE }, PIECE).imageUrl).toBe(IMAGE);
  });
});

describe('blockFormWithPickedPiece: a pick never replaces what the owner typed', () => {
  it('leaves a typed title and a typed summary as they are, fills the link, and says so', () => {
    const typed = { ...EMPTY, title: 'My own title', summary: 'My own words' };
    const after = pick(typed, PIECE);
    expect(after.title).toBe('My own title');
    expect(after.summary).toBe('My own words');
    expect(after.url).toBe('https://example.com/pieces/one');
    expect(after.pick.note).toBe(
      'Filled from a live piece: link. Left as you had it: title, summary.'
    );
    // No pick's note stays with the owner's words.
    expect(after.pick.wrote).toEqual({ title: '', summary: '' });
  });

  it('fills only the box that is empty when the other is typed', () => {
    const after = pick({ ...EMPTY, summary: 'My own words' }, PIECE);
    expect(after.title).toBe('Example piece one');
    expect(after.summary).toBe('My own words');
    expect(after.pick.note).toBe(
      'Filled from a live piece: link, title. Left as you had it: summary.'
    );
  });

  it('replaces what an earlier pick wrote with the second piece’s own', () => {
    const second = pick(pick(EMPTY, PIECE), SECOND_PIECE);
    expect(second).toMatchObject({
      title: 'Example piece two',
      url: 'https://example.com/pieces/two',
      summary: 'What the second example piece is about.',
    });
    expect(second.pick).toMatchObject({ contentId: 'piece-2', label: 'Aws' });
  });

  it('keeps text the owner changed after a pick, when another piece is picked', () => {
    const edited = type(pick(EMPTY, PIECE), 'summary', `${SUMMARY} And more.`);
    const second = pick(edited, SECOND_PIECE);
    expect(second.summary).toBe(`${SUMMARY} And more.`);
    // The title was not touched, so it is still the first pick's, and is replaced.
    expect(second.title).toBe('Example piece two');
  });

  it('treats a box as the owner’s once they type in it, even the very words a pick wrote', () => {
    const retyped = type(pick(EMPTY, PIECE), 'title', 'Example piece one');
    expect(retyped.pick.wrote.title).toBe('');
    expect(pick(retyped, SECOND_PIECE).title).toBe('Example piece one');
  });

  it('typing before any pick changes only the box', () => {
    expect(type(EMPTY, 'title', 'My own title')).toEqual({ ...EMPTY, title: 'My own title' });
  });
});

describe('blockFormWithPickedPiece: a row with no summary', () => {
  it('fills the rest, leaves a typed summary alone, and never writes "undefined"', () => {
    const after = pick({ ...EMPTY, summary: 'My own words' }, OLDER_SERVER_PIECE);
    expect(after.summary).toBe('My own words');
    expect(after.title).toBe('Example piece four');
    expect(after.url).toBe('https://example.com/pieces/four');
    for (const name of ['title', 'url', 'summary', 'imageUrl']) {
      expect(typeof after[name], name).toBe('string');
    }
    expect(Object.values(blockFromForm(after))).not.toContain(undefined);
    expect(JSON.stringify(after)).not.toContain('undefined');
  });

  it('leaves an empty summary box empty', () => {
    const after = pick(EMPTY, OLDER_SERVER_PIECE);
    expect(after.summary).toBe('');
    expect(after.pick.note).toBe('Filled from a live piece: link, title.');
  });

  it('does not leave the first piece’s summary beside a second piece that has none', () => {
    const second = pick(pick(EMPTY, PIECE), OLDER_SERVER_PIECE);
    expect(second.summary).toBe('');
    expect(second.title).toBe('Example piece four');
  });
});

describe('blockPickNote: the line under Link', () => {
  it('is empty before any pick', () => {
    expect(blockPickNote(EMPTY)).toBe('');
  });

  it('says what the pick filled, and the label the block will carry', () => {
    expect(blockPickNote(pick(EMPTY, PIECE))).toBe(
      'Filled from a live piece: link, title, summary. Label: Azure.'
    );
  });

  it('shows the label the way the admin shows a technology, and stores it as it was', () => {
    const picked = pick(EMPTY, SECOND_PIECE);
    expect(blockPickNote(picked)).toMatch(/Label: AWS\.$/);
    expect(picked.pick.label).toBe('Aws');
    expect(blockFromForm(picked).label).toBe('Aws');
  });

  it('names no label for a piece that has no technology', () => {
    expect(blockPickNote(pick(EMPTY, OLDER_SERVER_PIECE))).toBe(
      'Filled from a live piece: link, title.'
    );
  });

  it('is empty again once the owner changes the link', () => {
    expect(blockPickNote({ ...pick(EMPTY, PIECE), url: 'https://example.com/elsewhere' })).toBe('');
  });
});

describe('blockFromForm: the block that is added', () => {
  it('is only a title and a link for a block typed by hand', () => {
    const typed = { ...EMPTY, title: ' Example block ', url: ' https://example.com/a-block ' };
    expect(blockFromForm(typed)).toEqual({
      manual: true,
      title: 'Example block',
      url: 'https://example.com/a-block',
    });
  });

  it('carries the picked piece’s id and label while the link is still that piece’s', () => {
    const picked = pick(EMPTY, PIECE);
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
    const picked = pick(EMPTY, { ...PIECE, technology: '' });
    expect(blockFromForm(picked)).not.toHaveProperty('label');
    expect(blockFromForm(picked).contentId).toBe('piece-1');
  });

  it('carries neither once the owner changes the link: the block is then the owner’s own', () => {
    const changed = { ...pick(EMPTY, PIECE), url: 'https://example.com/elsewhere' };
    expect(pickStillHolds(changed)).toBe(false);
    const built = blockFromForm(changed);
    expect(built).not.toHaveProperty('contentId');
    expect(built).not.toHaveProperty('label');
    expect(built.url).toBe('https://example.com/elsewhere');
  });

  it('keeps the piece’s id when only the title or the summary was reworded', () => {
    const reworded = type(type(pick(EMPTY, PIECE), 'title', 'My own title'), 'summary', '');
    expect(blockFromForm(reworded)).toEqual({
      manual: true,
      title: 'My own title',
      url: 'https://example.com/pieces/one',
      label: 'Azure',
      contentId: 'piece-1',
    });
  });

  it('carries the image’s link exactly as the gallery stores it', () => {
    const withImage = { ...EMPTY, title: 'A', url: 'https://example.com', imageUrl: IMAGE };
    expect(blockFromForm(withImage).imageUrl).toBe(IMAGE);
  });
});

describe('blockError: why the form cannot be a block yet', () => {
  it('asks for a title', () => {
    expect(blockError({ ...EMPTY, url: 'https://example.com' })).toMatch(/title/);
  });

  it('asks for a link that starts with https://, and offers nothing else', () => {
    const message = blockError({ ...EMPTY, title: 'A', url: 'http://example.com' });
    expect(message).toBe('The link must start with https://.');
    // The Link box is a URL box, which no browser lets a path on the site
    // through, so the message does not offer one and the rule does not take one.
    expect(blockError({ ...EMPTY, title: 'A', url: '/a-path' })).toBe(message);
    expect(blockError({ ...EMPTY, title: 'A', url: 'https://example.com' })).toBe('');
  });

  it('has nothing to say about the image, which goes as the gallery stores it', () => {
    const ready = { ...EMPTY, title: 'A', url: 'https://example.com' };
    expect(blockError({ ...ready, imageUrl: IMAGE })).toBe('');
  });
});
