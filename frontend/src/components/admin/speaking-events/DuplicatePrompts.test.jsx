/** The question, the side-by-side merge, and what each answer writes. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DuplicatePrompts, { ASKED_AT_ONCE } from './DuplicatePrompts';
import useEventMerge, { KEPT_APART_STORAGE, PAIR_CHANGED, SERVER_NOT_READY } from './useEventMerge';
import { duplicatePairs } from './eventDuplicates';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: vi.fn(),
}));

const talk = (id, over = {}) => ({
  _docId: id,
  _etag: `"${id}"`,
  eventName: 'Example Conf',
  date: '2099-03-06',
  status: 'idea',
  display: false,
  ...over,
});
const listed = (id, over = {}) => ({
  id,
  title: 'Example Conf 2099',
  url: `https://example.org/${id}`,
  startDate: '2099-03-06',
  endDate: '2099-03-06',
  city: 'Exampleville',
  note: null,
  ...over,
});
const refused = (status, message) => Object.assign(new Error(message), { status });

const refresh = vi.fn();
const requestRemove = vi.fn();
const onNotGoing = vi.fn();

function Harness({ rows, isOpen = false }) {
  const merge = useEventMerge({ refresh });
  const pairs = duplicatePairs({ ...rows, keptApart: merge.keptApart });
  return (
    <DuplicatePrompts
      pairs={pairs}
      merge={merge}
      editor={{ isOpen, requestRemove }}
      onNotGoing={onNotGoing}
    />
  );
}
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const OWN_AND_LISTED = { talks: [talk('t1')], events: [listed('d1')] };
const TWO_OWN = { talks: [talk('t1'), talk('t2', { location: 'Exampleville' })] };
const TWO_LISTED = { events: [listed('d1'), listed('d2')] };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  refresh.mockResolvedValue(undefined);
  postJSON.mockResolvedValue({ ok: true });
  getJSON.mockResolvedValue({ items: [{ id: 't2', _etag: '"t2"' }] });
});

describe('merging', () => {
  it('shows both sides, saves the ones chosen, and keeps the reference', async () => {
    render(<Harness rows={OWN_AND_LISTED} />);
    press('Merge');
    const dialog = within(screen.getByRole('dialog'));
    const name = within(dialog.getByRole('group', { name: 'Name' }));
    expect(name.getByRole('radio', { name: /Added by you/ })).toBeChecked();
    fireEvent.click(name.getByRole('radio', { name: /From Community Days/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(postJSON).toHaveBeenCalledTimes(1);
    const [[route, body]] = postJSON.mock.calls;
    expect(route).toBe('upsertSpeakerEvent');
    expect(body).toMatchObject({ docId: 't1', merge: true, ifMatch: '"t1"' });
    expect(body.data).toMatchObject({
      eventName: 'Example Conf 2099',
      mergedFrom: [{ source: 'community-days', id: 'd1' }],
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('saves the kept entry before it deletes the other', async () => {
    render(<Harness rows={TWO_OWN} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(2));
    expect(postJSON.mock.calls.map(([route, body]) => [route, body.docId])).toEqual([
      ['upsertSpeakerEvent', 't1'],
      ['deleteSpeakerEvent', 't2'],
    ]);
  });

  it('deletes nothing when the save is refused', async () => {
    postJSON.mockRejectedValue(refused(500, 'boom'));
    render(<Harness rows={TWO_OWN} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    expect(await screen.findByText('Nothing was saved: boom')).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the entry to delete has changed since', async () => {
    getJSON.mockResolvedValue({ items: [{ id: 't2', _etag: '"newer"' }] });
    render(<Harness rows={TWO_OWN} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    expect(await screen.findByText(PAIR_CHANGED)).toBeInTheDocument();
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('counts an entry that is already gone as deleted', async () => {
    postJSON.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(refused(404, 'gone'));
    render(<Harness rows={TWO_OWN} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    expect(await screen.findByText(/^Merged into your entry/)).toBeInTheDocument();
  });

  it('closes, and says so, when the merge was saved but the other entry could not be deleted', async () => {
    postJSON.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(refused(500, 'boom'));
    render(<Harness rows={TWO_OWN} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    expect(await screen.findByText(/was saved, but the other entry.*boom/)).toBeInTheDocument();
    // Left open, a second Merge would join the texts again.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('creates one new entry from two directory events, never over an existing one', async () => {
    render(<Harness rows={TWO_LISTED} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postJSON.mock.calls[0][1]).toMatchObject({ docId: 'event-d1', createOnly: true });
  });

  it('names the server deploy when the live server does not know the field yet', async () => {
    postJSON.mockRejectedValue(
      refused(400, 'The save names a field a talk does not have, so nothing was saved.')
    );
    render(<Harness rows={OWN_AND_LISTED} />);
    press('Merge');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge' }));
    expect(await screen.findByText(SERVER_NOT_READY)).toBeInTheDocument();
  });
});

describe('not merging', () => {
  it('tells two entries of one name apart', () => {
    render(<Harness rows={TWO_OWN} />);
    press('Don’t merge');
    press(/^Delete “Example Conf” \( ?Second/);
    expect(requestRemove).toHaveBeenCalledWith('t2');
  });

  it('deletes the owner’s entry through the editor, which asks first', () => {
    render(<Harness rows={OWN_AND_LISTED} />);
    press('Don’t merge');
    press(/^Delete “Example Conf”/);
    expect(requestRemove).toHaveBeenCalledWith('t1');
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('stops listing the directory’s copy by remembering it on the owner’s entry', async () => {
    render(<Harness rows={OWN_AND_LISTED} />);
    press('Don’t merge');
    press(/^Stop listing/);
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(Object.keys(postJSON.mock.calls[0][1].data)).toEqual(['mergedFrom']);
  });

  it('marks one of two directory events Not going', () => {
    render(<Harness rows={TWO_LISTED} />);
    press('Don’t merge');
    fireEvent.click(screen.getAllByRole('button', { name: /^Stop listing/ })[1]);
    expect(onNotGoing).toHaveBeenCalledWith(expect.objectContaining({ id: 'd2' }));
  });

  it('keeps both: stored on the entry, or in the browser for two directory events', async () => {
    const { unmount } = render(<Harness rows={OWN_AND_LISTED} />);
    press('Don’t merge');
    press('Keep both');
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postJSON.mock.calls[0][1].data).toEqual({ notDuplicateOf: ['community-days:d1'] });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    unmount();
    postJSON.mockClear();
    render(<Harness rows={TWO_LISTED} />);
    press('Don’t merge');
    press('Keep both');
    await waitFor(() => expect(screen.queryByText('Are these the same event?')).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(KEPT_APART_STORAGE))).toHaveLength(1);
  });
});

describe('the list of questions', () => {
  it('waits while a form is open, and shows a few at a time', () => {
    const talks = Array.from({ length: 4 }, (_, i) => talk(`t${i}`));
    render(<Harness rows={{ talks }} isOpen />);
    expect(screen.getAllByText('Are these the same event?')).toHaveLength(ASKED_AT_ONCE);
    expect(screen.getByText('1 more to answer after these.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Merge' })[0]).toBeDisabled();
  });
});
