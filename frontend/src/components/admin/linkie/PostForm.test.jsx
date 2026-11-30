/**
 * Add a Post, with its address picked from the live pieces instead of pasted
 * (#1951). What must hold: a pick fills URL with the piece's link; the
 * piece's title becomes the caption only when the caption is not the owner's
 * own words (empty, or still what an earlier pick wrote), and the stand-in
 * title of an untitled piece is never written; a piece with no link, or one
 * that is already a post on the profile, cannot be picked; a list that cannot
 * be read leaves the form usable; both fields can still be typed into; and
 * nothing in the picker's dialog adds the post.
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EMPTY_POST_FORM } from '@/lib/linkie';

const loadRecords = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn() }));
// The real module's list, limits and link rule, with only the request replaced.
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: vi.fn(async () => []),
  getSourceLabel: () => 'Uploaded',
}));

const { default: PostForm, captionFromPiece, formWithPickedPiece } = await import('./PostForm');

const PIECE = {
  id: 'piece-1',
  title: 'Example Piece',
  date: '2026-08-14',
  url: 'https://example.com/example-piece',
  technology: '',
};
const PIECE_WITHOUT_LINK = {
  id: 'piece-2',
  title: 'Piece Without A Link',
  date: '2026-09-01',
  url: null,
  technology: '',
};

const SECOND_PIECE = {
  id: 'piece-3',
  title: 'Second Example Piece',
  date: '2026-09-02',
  url: 'https://example.com/second-piece',
  technology: '',
};
// A piece with no title of its own: the server names it "Article <id>".
const UNTITLED_PIECE = {
  id: 'piece-4',
  title: 'Article piece-4',
  date: '2026-09-03',
  url: 'https://example.com/untitled-piece',
  technology: '',
};

const LABEL = 'Pick a live piece';

/**
 * The form with the state the Links tab holds for it; `onSubmit` gets the
 * form as it is when Add Post is pressed. `posts` and `postsLoading` are the
 * profile's posts as the tab hands them over.
 */
function Harness({ initial = EMPTY_POST_FORM, onSubmit = () => {}, posts, postsLoading }) {
  const [form, setForm] = useState(initial);
  return (
    <PostForm
      form={form}
      setForm={setForm}
      busyId={null}
      canWrite
      uploadingImage={false}
      onUploadingChange={() => {}}
      onSubmit={() => onSubmit(form)}
      posts={posts}
      postsLoading={postsLoading}
    />
  );
}

const urlField = () => screen.getByLabelText('URL');
const captionField = () => screen.getByLabelText('Text (caption)');
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Press Pick beside URL and wait for its dialog. */
async function openPicker() {
  const button = screen.getByRole('button', { name: LABEL });
  fireEvent.click(button);
  return { button, dialog: within(await screen.findByRole('dialog', { name: LABEL })) };
}

/** Open the picker and press the piece with this title. */
async function pick(title) {
  const { button, dialog } = await openPicker();
  fireEvent.click(await dialog.findByRole('button', { name: new RegExp(`^${title}`) }));
  return button;
}

beforeEach(() => {
  loadRecords.mockReset().mockResolvedValue({
    rows: [PIECE, PIECE_WITHOUT_LINK],
    total: 2,
    technologies: [],
  });
});

describe('the post’s address, picked from the live pieces', () => {
  it('fills URL with the piece’s link, and the empty caption with its title', async () => {
    render(<Harness />);
    const button = await pick('Example Piece');
    await closed();
    expect(loadRecords).toHaveBeenCalledWith('content', { q: '', technology: '', limit: 50 });
    expect(urlField()).toHaveValue('https://example.com/example-piece');
    expect(captionField()).toHaveValue('Example Piece');
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('keeps a caption that was already typed', async () => {
    render(<Harness />);
    fireEvent.change(captionField(), { target: { value: 'My own words' } });
    await pick('Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/example-piece');
    expect(captionField()).toHaveValue('My own words');
  });

  it('counts a caption of only spaces as empty', async () => {
    render(<Harness />);
    fireEvent.change(captionField(), { target: { value: '   ' } });
    await pick('Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Example Piece');
  });

  it('replaces an address that was typed before, and changes no other field', async () => {
    render(<Harness initial={{ ...EMPTY_POST_FORM, url: 'https://example.com/typed-first' }} />);
    const provider = screen.getByLabelText('Provider').value;
    const account = screen.getByLabelText('Account Name').value;
    await pick('Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/example-piece');
    expect(screen.getByLabelText('Provider')).toHaveValue(provider);
    expect(screen.getByLabelText('Account Name')).toHaveValue(account);
  });

  it('can still be typed into after a pick, and so can the caption', async () => {
    render(<Harness />);
    await pick('Example Piece');
    await closed();
    fireEvent.change(urlField(), { target: { value: 'https://example.com/typed-instead' } });
    fireEvent.change(captionField(), { target: { value: 'Typed instead' } });
    expect(urlField()).toHaveValue('https://example.com/typed-instead');
    expect(captionField()).toHaveValue('Typed instead');
  });

  it('does not let a piece with no link be picked, and says why', async () => {
    render(<Harness />);
    const { dialog } = await openPicker();
    const without = await dialog.findByRole('button', { name: /^Piece Without A Link/ });
    expect(without).toHaveAttribute('aria-disabled', 'true');
    expect(without).toHaveAccessibleName(/without a link$/);
    fireEvent.click(without);
    expect(screen.getByRole('dialog', { name: LABEL })).toBeInTheDocument();
    expect(urlField()).toHaveValue('');
    expect(captionField()).toHaveValue('');
  });

  it('leaves the form usable when the list cannot be read: the dialog says so and closes, and the fields are typed into', async () => {
    // The website can go live before the server route that lists the pieces.
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const { button, dialog } = await openPicker();
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Could not read the list: the service is not there yet'
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await closed();
    await waitFor(() => expect(button).toHaveFocus());

    fireEvent.change(urlField(), { target: { value: 'https://example.com/pasted-by-hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Post' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].url).toBe('https://example.com/pasted-by-hand');
  });

  it('adds the post only when Add Post is pressed, with what was picked', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const { dialog } = await openPicker();
    const search = dialog.getByRole('searchbox', { name: 'Search titles' });
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece/ }));
    await closed();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Add Post' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      url: 'https://example.com/example-piece',
      text: 'Example Piece',
    });
  });

  it('sits beside URL and shows at most three words', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.parentElement).toBe(urlField().parentElement);
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(button).toHaveAttribute('type', 'button');
    // The field may shrink to make room, so the pair fits a phone's width.
    expect(urlField().parentElement).toHaveClass('flex', '[&>*]:min-w-0');
  });
});

describe('a second pick', () => {
  beforeEach(() => {
    loadRecords.mockResolvedValue({
      rows: [PIECE, SECOND_PIECE, UNTITLED_PIECE],
      total: 3,
      technologies: [],
    });
  });

  it('replaces the caption the first pick wrote, so the post never pairs one piece’s address with another’s title', async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await pick('Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Example Piece');
    await pick('Second Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/second-piece');
    expect(captionField()).toHaveValue('Second Example Piece');
    fireEvent.click(screen.getByRole('button', { name: 'Add Post' }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      url: 'https://example.com/second-piece',
      text: 'Second Example Piece',
    });
  });

  it('and a third replaces the second’s', async () => {
    render(<Harness />);
    await pick('Example Piece');
    await closed();
    await pick('Second Example Piece');
    await closed();
    await pick('Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/example-piece');
    expect(captionField()).toHaveValue('Example Piece');
  });

  it('keeps a caption the owner typed before the first pick, through both picks', async () => {
    render(<Harness />);
    fireEvent.change(captionField(), { target: { value: 'My own words' } });
    await pick('Example Piece');
    await closed();
    await pick('Second Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/second-piece');
    expect(captionField()).toHaveValue('My own words');
  });

  it('keeps a caption the owner edited after the first pick wrote it', async () => {
    render(<Harness />);
    await pick('Example Piece');
    await closed();
    fireEvent.change(captionField(), { target: { value: 'Example Piece, in my own words' } });
    await pick('Second Example Piece');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/second-piece');
    expect(captionField()).toHaveValue('Example Piece, in my own words');
  });

  it('fills the caption again after the owner cleared it', async () => {
    render(<Harness />);
    await pick('Example Piece');
    await closed();
    fireEvent.change(captionField(), { target: { value: '' } });
    await pick('Second Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Second Example Piece');
  });

  it('still knows the owner’s words from a picked title after a pick that changed nothing', async () => {
    render(<Harness />);
    fireEvent.change(captionField(), { target: { value: 'My own words' } });
    await pick('Example Piece');
    await closed();
    // The owner now clears their words; the next pick may fill the caption.
    fireEvent.change(captionField(), { target: { value: '' } });
    await pick('Second Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Second Example Piece');
  });
});

describe('a piece with no title of its own ("Article <id>")', () => {
  beforeEach(() => {
    loadRecords.mockResolvedValue({
      rows: [PIECE, UNTITLED_PIECE],
      total: 2,
      technologies: [],
    });
  });

  it('fills URL and leaves an empty caption empty', async () => {
    render(<Harness />);
    await pick('Article piece-4');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/untitled-piece');
    expect(captionField()).toHaveValue('');
  });

  it('leaves a caption the owner typed as it is', async () => {
    render(<Harness />);
    fireEvent.change(captionField(), { target: { value: 'My own words' } });
    await pick('Article piece-4');
    await closed();
    expect(captionField()).toHaveValue('My own words');
  });

  it('empties a caption that still holds an earlier pick’s title, which belongs to another piece', async () => {
    render(<Harness />);
    await pick('Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Example Piece');
    await pick('Article piece-4');
    await closed();
    expect(urlField()).toHaveValue('https://example.com/untitled-piece');
    expect(captionField()).toHaveValue('');
    // And the pick after that fills it again.
    await pick('Example Piece');
    await closed();
    expect(captionField()).toHaveValue('Example Piece');
  });
});

describe('a piece that is already a post on the profile', () => {
  const POSTS = [{ _id: 'post-1', url: 'https://example.com/example-piece' }];

  beforeEach(() => {
    loadRecords.mockResolvedValue({
      rows: [PIECE, PIECE_WITHOUT_LINK, SECOND_PIECE],
      total: 3,
      technologies: [],
    });
  });

  it('cannot be picked, and says "already posted"', async () => {
    render(<Harness posts={POSTS} />);
    const { dialog } = await openPicker();
    const posted = await dialog.findByRole('button', { name: /^Example Piece/ });
    expect(posted).toHaveAttribute('aria-disabled', 'true');
    expect(posted).toHaveAccessibleName(/already posted$/);
    fireEvent.click(posted);
    expect(screen.getByRole('dialog', { name: LABEL })).toBeInTheDocument();
    expect(urlField()).toHaveValue('');
    expect(dialog.getByRole('status')).toHaveTextContent(
      '1 available · 1 already posted · 1 without a link'
    );
    // A piece that is not a post yet is picked as before.
    fireEvent.click(dialog.getByRole('button', { name: /^Second Example Piece/ }));
    await closed();
    expect(urlField()).toHaveValue('https://example.com/second-piece');
  });

  it('holds every piece back while the profile’s posts are still being read, and says so', async () => {
    const { rerender } = render(<Harness posts={[]} postsLoading />);
    const { dialog } = await openPicker();
    const waiting = await dialog.findByRole('button', { name: /^Second Example Piece/ });
    expect(waiting).toHaveAttribute('aria-disabled', 'true');
    expect(waiting).toHaveAccessibleName(/not checked yet$/);
    // A piece with no link says that instead: it could not be picked either way.
    expect(dialog.getByRole('button', { name: /^Piece Without A Link/ })).toHaveAccessibleName(
      /without a link$/
    );
    // The posts land while the dialog is open.
    rerender(<Harness posts={POSTS} postsLoading={false} />);
    await waitFor(() =>
      expect(dialog.getByRole('button', { name: /^Second Example Piece/ })).not.toHaveAttribute(
        'aria-disabled'
      )
    );
    expect(dialog.getByRole('button', { name: /^Example Piece/ })).toHaveAccessibleName(
      /already posted$/
    );
  });

  it('lets every piece with a link be picked when the form is given no posts', async () => {
    render(<Harness />);
    const { dialog } = await openPicker();
    expect(await dialog.findByRole('button', { name: /^Example Piece/ })).not.toHaveAttribute(
      'aria-disabled'
    );
  });
});

describe('captionFromPiece', () => {
  it('is the piece’s title, without the spaces around it', () => {
    expect(captionFromPiece(PIECE)).toBe('Example Piece');
    expect(captionFromPiece({ id: 'piece-9', title: '  Example Piece  ' })).toBe('Example Piece');
  });

  it('is empty for the stand-in title of a piece that has none, and for no title at all', () => {
    expect(captionFromPiece(UNTITLED_PIECE)).toBe('');
    expect(captionFromPiece({ id: 42, title: 'Article 42' })).toBe('');
    expect(captionFromPiece({ id: 'piece-9' })).toBe('');
    expect(captionFromPiece(null)).toBe('');
  });

  it('keeps a real title that only looks like the stand-in: it must name this piece’s own id', () => {
    expect(captionFromPiece({ id: 'piece-9', title: 'Article 42' })).toBe('Article 42');
    expect(captionFromPiece({ id: 'piece-9', title: 'Article piece-9, revisited' })).toBe(
      'Article piece-9, revisited'
    );
  });
});

describe('formWithPickedPiece', () => {
  const form = { ...EMPTY_POST_FORM, accountName: 'Example Account' };

  it('replaces a caption that is exactly what the pick before wrote, and no other', () => {
    const afterFirst = formWithPickedPiece(form, PIECE);
    expect(formWithPickedPiece(afterFirst, SECOND_PIECE, 'Example Piece').text).toBe(
      'Second Example Piece'
    );
    // Not told what the earlier pick wrote, it takes the caption for the owner's words.
    expect(formWithPickedPiece(afterFirst, SECOND_PIECE).text).toBe('Example Piece');
    const edited = { ...afterFirst, text: 'Example Piece!' };
    expect(formWithPickedPiece(edited, SECOND_PIECE, 'Example Piece').text).toBe('Example Piece!');
  });

  it('never writes the stand-in title of an untitled piece', () => {
    expect(formWithPickedPiece(form, UNTITLED_PIECE).text).toBe('');
    expect(formWithPickedPiece({ ...form, text: 'Mine' }, UNTITLED_PIECE).text).toBe('Mine');
    expect(
      formWithPickedPiece({ ...form, text: 'Example Piece' }, UNTITLED_PIECE, 'Example Piece').text
    ).toBe('');
  });

  it('takes the link and, for an empty caption, the title; every other field is kept', () => {
    expect(formWithPickedPiece(form, PIECE)).toEqual({
      ...form,
      url: 'https://example.com/example-piece',
      text: 'Example Piece',
    });
  });

  it('keeps a typed caption exactly as it was typed', () => {
    const typed = { ...form, text: ' My own words ' };
    expect(formWithPickedPiece(typed, PIECE).text).toBe(' My own words ');
  });

  it('never puts anything but text in the caption', () => {
    expect(formWithPickedPiece(form, { ...PIECE, title: undefined }).text).toBe('');
    expect(formWithPickedPiece({ ...form, text: undefined }, PIECE).text).toBe('Example Piece');
  });

  it('does not change the form it was given', () => {
    const before = { ...form };
    formWithPickedPiece(form, PIECE);
    expect(form).toEqual(before);
  });
});
