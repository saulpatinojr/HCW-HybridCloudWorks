/**
 * The two links of the talk form that can be picked instead of pasted
 * (#1951): the slides link from the live pieces, and the image link from the
 * Image Gallery. The form is drawn with its real editor (useEventEditor), so
 * "Unsaved changes" and the save are the ones the Page has.
 *
 * What must hold: a pick fills the field; it marks the form unsaved exactly
 * as typing does; the field stays an ordinary URL field that can still be
 * typed into and that passes its own check with the picked value; a piece
 * with no link cannot be picked; a list that cannot be read leaves the form
 * usable; and nothing in a picker's dialog saves the talk.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const postJSON = vi.fn();
const loadRecords = vi.fn();
const loadGalleryItems = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: vi.fn(),
}));
// The real module's list, limits and link rule, with only the request replaced.
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));
vi.mock('@/lib/imageGallery', () => ({
  loadGalleryItems: (...args) => loadGalleryItems(...args),
  getSourceLabel: () => 'Uploaded',
}));
// As on the live site, where the API is on another address than the pages:
// a stored path gets that address in front of it.
vi.mock('@/lib/functionsBase', () => ({
  resolveMediaUrl: (url) =>
    typeof url === 'string' && url.startsWith('/api/') ? `https://api.example.com${url}` : url,
}));
// The pieces box under a stored talk is tested on SpeakingEventsPage.test.jsx,
// with the router it links through.
vi.mock('./TalkPipeline', () => ({ default: () => null }));

const { danglingDescriptions, unnamedLines } = await import('@/test-utils/hints');
const { default: EventForm } = await import('./EventForm');
const { default: useEventEditor } = await import('./useEventEditor');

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
const IMAGE = {
  id: 'image-1',
  title: 'Example Image',
  imageUrl: '/api/public/media/covers/an-image.png',
};

const STORED = { refresh: vi.fn(async () => {}) };

/** The talk form on a new manual entry, with the editor the Page uses. */
function Harness() {
  const editor = useEventEditor(STORED);
  if (!editor.isOpen) {
    return (
      <button type="button" onClick={editor.openManual}>
        Add a talk
      </button>
    );
  }
  return <EventForm editor={editor} />;
}

function openForm() {
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
  return screen.getByRole('form', { name: 'New Manual Entry' });
}

const slidesField = () => screen.getByLabelText('Presentation URL');
const imageField = () => screen.getByLabelText('Event Image URL');
const unsaved = () => screen.queryByText('Unsaved changes');
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Press a Pick button and wait for its dialog. Answers the button and the dialog's queries. */
async function openPicker(name) {
  const button = screen.getByRole('button', { name });
  fireEvent.click(button);
  return { button, dialog: within(await screen.findByRole('dialog', { name })) };
}

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ success: true });
  loadRecords.mockReset().mockResolvedValue({
    rows: [PIECE, PIECE_WITHOUT_LINK],
    total: 2,
    technologies: [],
  });
  loadGalleryItems.mockReset().mockResolvedValue([IMAGE]);
  STORED.refresh.mockClear();
});

describe('the slides link, picked from the live pieces', () => {
  it('fills the field with the piece’s link and marks the form unsaved, as typing would', async () => {
    openForm();
    expect(slidesField()).toHaveValue('');
    expect(unsaved()).not.toBeInTheDocument();

    const { button, dialog } = await openPicker('Pick a live piece');
    expect(loadRecords).toHaveBeenCalledWith('content', { q: '', technology: '', limit: 50 });
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece/ }));
    await closed();

    expect(slidesField()).toHaveValue('https://example.com/example-piece');
    expect(unsaved()).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
    // Nothing but the link was taken: no other field changed.
    expect(screen.getByLabelText('Event Name *')).toHaveValue('');
    expect(imageField()).toHaveValue('');
  });

  it('leaves the field an ordinary URL field: the picked value passes its check, and it can still be typed over', async () => {
    openForm();
    const { dialog } = await openPicker('Pick a live piece');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece/ }));
    await closed();

    const field = slidesField();
    expect(field).toHaveAttribute('type', 'url');
    expect(field).not.toHaveAttribute('readonly');
    expect(field.validity.valid).toBe(true);
    fireEvent.change(field, { target: { value: 'https://example.com/typed-instead' } });
    expect(field).toHaveValue('https://example.com/typed-instead');
    // The field's own check still refuses what is not an address.
    fireEvent.change(field, { target: { value: 'not an address' } });
    expect(field.validity.valid).toBe(false);
  });

  it('saves the picked link with the talk, through the form’s own Save', async () => {
    const form = openForm();
    fireEvent.change(screen.getByLabelText('Event Name *'), { target: { value: 'Example Talk' } });
    const { dialog } = await openPicker('Pick a live piece');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece/ }));
    await closed();
    // Opening the dialog and picking did not save anything.
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.submit(form);
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    expect(postJSON).toHaveBeenCalledWith(
      'upsertSpeakerEvent',
      expect.objectContaining({
        data: expect.objectContaining({
          eventName: 'Example Talk',
          presentationUrl: 'https://example.com/example-piece',
        }),
      })
    );
  });

  it('does not let a piece with no link be picked, and says why', async () => {
    openForm();
    const { dialog } = await openPicker('Pick a live piece');
    const without = await dialog.findByRole('button', { name: /^Piece Without A Link/ });
    expect(without).toHaveAttribute('aria-disabled', 'true');
    expect(without).toHaveAccessibleName(/without a link$/);
    fireEvent.click(without);
    expect(screen.getByRole('dialog', { name: 'Pick a live piece' })).toBeInTheDocument();
    expect(slidesField()).toHaveValue('');
    expect(unsaved()).not.toBeInTheDocument();
  });

  it('leaves the form usable when the list cannot be read: the dialog says so and closes, and the field is typed into', async () => {
    // The website can go live before the server route that lists the pieces.
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    openForm();
    const { button, dialog } = await openPicker('Pick a live piece');
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Could not read the list: could not reach the server.'
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await closed();
    await waitFor(() => expect(button).toHaveFocus());

    // The form is as it was, and typing works.
    expect(screen.getByRole('form', { name: 'New Manual Entry' })).toBeInTheDocument();
    expect(unsaved()).not.toBeInTheDocument();
    fireEvent.change(slidesField(), { target: { value: 'https://example.com/pasted-by-hand' } });
    expect(slidesField()).toHaveValue('https://example.com/pasted-by-hand');
    expect(unsaved()).toBeInTheDocument();
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('never saves the talk from inside the dialog: not by Enter in the search box, not by a press', async () => {
    openForm();
    const { dialog } = await openPicker('Pick a live piece');
    await dialog.findByRole('button', { name: /^Example Piece/ });
    const search = dialog.getByRole('searchbox', { name: 'Search titles' });
    // The search box belongs to no form, so Enter in it has nothing to send.
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.click(dialog.getByRole('button', { name: /^Piece Without A Link/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await closed();
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.getByRole('form', { name: 'New Manual Entry' })).toBeInTheDocument();
  });
});

describe('the image link, picked from the Image Gallery', () => {
  /** The "Use image" button on the card of the picture with this title. */
  async function addButton(dialog, title) {
    const name = await dialog.findByText(title);
    return within(name.parentElement).getByRole('button', { name: /Use image/ });
  }

  it('fills the field with the whole address of the picture and marks the form unsaved', async () => {
    openForm();
    expect(unsaved()).not.toBeInTheDocument();
    const { button, dialog } = await openPicker('Pick an image');
    fireEvent.click(await addButton(dialog, 'Example Image'));
    await closed();

    const field = imageField();
    // A whole address, which is all this field's check and the server's take.
    expect(field).toHaveValue('https://api.example.com/api/public/media/covers/an-image.png');
    expect(field).toHaveAttribute('type', 'url');
    expect(field.validity.valid).toBe(true);
    expect(unsaved()).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
    expect(slidesField()).toHaveValue('');
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('leaves the form usable when the gallery cannot be read', async () => {
    loadGalleryItems.mockRejectedValue(new Error('the service is busy'));
    openForm();
    const { dialog } = await openPicker('Pick an image');
    expect(await dialog.findByRole('alert')).toHaveTextContent('Gallery unavailable');
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await closed();
    fireEvent.change(imageField(), { target: { value: 'https://example.com/pasted.png' } });
    expect(imageField()).toHaveValue('https://example.com/pasted.png');
    expect(unsaved()).toBeInTheDocument();
  });
});

describe('the two Pick buttons on the form', () => {
  it('sit beside their own fields, show at most three words, and do not send the form', () => {
    openForm();
    for (const [name, field] of [
      ['Pick a live piece', slidesField()],
      ['Pick an image', imageField()],
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button.parentElement).toBe(field.parentElement);
      expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
      expect(button).toHaveAttribute('type', 'button');
      // The field may shrink to make room, so the pair fits a phone's width.
      expect(field.parentElement).toHaveClass('flex', '[&>*]:min-w-0');
      expect(button).toHaveClass('shrink-0');
    }
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('leave every other field of the form as it was drawn before, with no wrapper around its input', () => {
    openForm();
    const location = screen.getByLabelText('Location override');
    expect(location.parentElement).toContainElement(
      screen.getByText('Location override', { selector: 'label' })
    );
  });
});

describe('the hints of the talk form are read with their boxes', () => {
  it('has each box, and each list of rows, named the hint drawn for it', () => {
    const form = openForm();
    // A box in a row with a Pick button, a plain box and a pull-down.
    expect(screen.getByLabelText('CFP deadline')).toHaveAccessibleDescription(
      'When the call for papers closes; the Calendar reads it.'
    );
    const status = screen.getByLabelText('Status');
    expect(status).toHaveAttribute('aria-describedby', 'speaking-event-status-hint');
    expect(status).toHaveAccessibleDescription(
      document.getElementById('speaking-event-status-hint').textContent
    );
    // The Evidence rows are one named group, described by the line under its name.
    expect(screen.getByRole('group', { name: 'Evidence' })).toHaveAccessibleDescription(
      'Links that prove the engagement — the Ambassador page imports them.'
    );
    expect(screen.getByRole('group', { name: 'Sessions' })).toHaveAccessibleDescription(
      /^Each talk given at this event/
    );
    // A box with no hint names nothing; a Pick button is not described by a box's hint.
    expect(screen.getByLabelText('Location override')).not.toHaveAttribute('aria-describedby');
    expect(slidesField()).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(form)).toEqual([]);
    expect(danglingDescriptions(form)).toEqual([]);
  });
});
