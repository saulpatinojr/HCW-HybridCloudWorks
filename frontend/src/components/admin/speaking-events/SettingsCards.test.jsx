/**
 * The two Events to apply to cards on Speaking → Settings: the choices, and the
 * events that came off the list, each put back or deleted for good.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FUTURE_EVENTS_DEFAULTS } from '@/lib/futureEventsSettings';
import FutureEventsCard from './FutureEventsCard';
import OffListCard from './OffListCard';
import { eventRoute } from './useApplyEvents';

const getJSON = vi.fn();
const sendJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));

const landed = (data) => ({ data, loaded: true, error: '', pending: false, loading: false });
const settings = (over = {}) => ({
  values: { ...FUTURE_EVENTS_DEFAULTS, ...over },
  set: vi.fn(),
  saving: false,
  problem: '',
  read: landed({}),
  retry: vi.fn(),
});

describe('the Events to apply to card', () => {
  it('saves each choice as its own kind of value', () => {
    const mine = settings();
    render(<FutureEventsCard settings={mine} />);
    const pick = (label, value) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pick('Default view', 'open');
    pick('Default order', 'close');
    pick('Keep declined events for', '0');
    pick('Highlight a closing call', '14');
    pick('Ask about duplicates', '80');
    expect(mine.set.mock.calls).toEqual([
      ['view', 'open'],
      ['sort', 'close'],
      ['daysKept', 0],
      ['warnDays', 14],
      ['match', 80],
    ]);
  });

  it('says what went wrong with the last choice, with a way to try again', () => {
    const mine = { ...settings(), problem: 'Not saved.' };
    render(<FutureEventsCard settings={mine} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mine.retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Not saved.');
  });
});

describe('the Off your list card', () => {
  const talk = (over = {}) => ({
    _docId: 'm1',
    _etag: '"t1"',
    eventName: 'Example Conf',
    date: '2020-03-01',
    status: 'declined',
    cfpDeadline: '2020-01-01',
    ...over,
  });
  const note = (over = {}) => ({
    eventId: 'event-9',
    status: 'not_going',
    notes: 'Too far',
    costs: { travel: 100, lodging: null, other: null },
    estimate: null,
    etag: '"n9"',
    updatedAt: '2020-02-01T10:00:00Z',
    event: { title: 'Example Day', startDate: '2020-04-01', callCloses: '2020-01-10' },
    ...over,
  });
  const editor = () => ({ deleting: null, requestRemove: vi.fn(), quick: {} });
  const show = async ({
    talks = [],
    saved = [],
    events = [],
    over = {},
    by = editor(),
    broken = {},
  } = {}) => {
    getJSON.mockResolvedValue({ status: 'ok', keySet: true, events, saved });
    const refresh = vi.fn();
    const failed = { ...landed([]), loaded: false, error: 'Read failed.' };
    const stored = { ...landed(talks), refresh };
    render(
      <OffListCard
        data={{
          stored: broken.stored ? failed : stored,
          sessionize: broken.sessionize ? failed : landed([]),
          rows: { manualEntries: talks },
        }}
        editor={by}
        settings={{ ...settings(over), ...(broken.settings ? { read: failed } : {}) }}
      />
    );
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    return { by, refresh };
  };

  beforeEach(() => {
    getJSON.mockReset();
    sendJSON.mockReset().mockResolvedValue({});
    postJSON.mockReset().mockResolvedValue({});
  });

  it('lists only what the rule took off, and never a Sessionize talk', async () => {
    await show({
      talks: [
        talk(),
        talk({ _docId: 'm2', eventName: 'Still Here', cfpDeadline: '2099-01-01' }),
        talk({ _docId: 'm3', eventName: 'Going', status: 'accepted' }),
        talk({ _docId: 'm4', eventName: 'From Sessionize', sessionizeId: 7 }),
      ],
      saved: [note()],
    });
    await screen.findByText('Example Day');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Example Conf')).toBeInTheDocument();
  });

  it('deletes the owner’s own event through the hub’s question', async () => {
    const { by } = await show({ talks: [talk()] });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Example Conf for good' }));
    expect(by.requestRemove).toHaveBeenCalledWith('m1');
  });

  it('asks before deleting what was saved for a directory event, then sends its version', async () => {
    await show({ saved: [note()] });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Example Day for good' }));
    expect(sendJSON).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('cannot be undone');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(eventRoute('event-9'), 'DELETE', undefined, {
        headers: { 'If-Match': '"n9"' },
      })
    );
  });

  it('says so when the directory still lists the event', async () => {
    const listed = { id: 'event-9', title: 'Example Day', startDate: '2020-04-01', note: note() };
    await show({ events: [listed] });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Example Day for good' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('still lists this event');
  });

  it.each(['stored', 'sessionize', 'settings'])(
    'offers nothing to delete while the %s read has failed',
    async (name) => {
      await show({ talks: [talk()], saved: [note()], broken: { [name]: true } });
      expect(await screen.findByText('Read failed.')).toBeInTheDocument();
      expect(screen.queryByRole('listitem')).toBeNull();
      expect(screen.queryByText('Nothing is off your list.')).toBeNull();
    }
  );

  it('leaves out the directory copy of an event the owner merged', async () => {
    const mergedFrom = [{ source: 'community-days', id: 'event-9' }];
    await show({ talks: [talk({ mergedFrom })], saved: [note()] });
    expect(await screen.findByText('Example Conf')).toBeInTheDocument();
    expect(screen.queryByText('Example Day')).toBeNull();
  });

  it('does not offer to put back an event of the owner’s that is over', async () => {
    await show({ talks: [talk()] });
    await screen.findByText('Example Conf');
    expect(screen.queryByRole('button', { name: /Put Example Conf back/ })).toBeNull();
  });

  it('draws ten, then all', async () => {
    await show({
      talks: Array.from({ length: 12 }, (_, i) =>
        talk({ _docId: `m${i}`, eventName: `Conf ${i}` })
      ),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
  });

  it('puts either kind back, keeping its notes and costs', async () => {
    await show({ talks: [talk({ date: '2099-03-01' })], saved: [note()] });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Put Example Day back on your list' })
    );
    await waitFor(() => expect(sendJSON).toHaveBeenCalled());
    expect(sendJSON.mock.calls[0]).toEqual([
      eventRoute('event-9'),
      'PUT',
      expect.objectContaining({
        status: '',
        notes: 'Too far',
        costs: expect.objectContaining({ travel: 100 }),
        etag: '"n9"',
      }),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Put Example Conf back on your list' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('upsertSpeakerEvent', {
        docId: 'm1',
        data: { status: 'idea' },
        merge: true,
        ifMatch: '"t1"',
      })
    );
  });

  it('is empty when events are kept for good', async () => {
    await show({ talks: [talk()], over: { daysKept: 0 } });
    expect(await screen.findByText('Nothing is off your list.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
