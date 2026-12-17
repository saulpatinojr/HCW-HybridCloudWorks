/**
 * A talk and its event (#2228): the owner's Event box under a stored talk,
 * and the event made by itself when the owner saves a new talk. Made-up data
 * only.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

// The Pipeline box has its own tests; here it would only add reads.
vi.mock('./TalkPipeline', () => ({ default: () => null }));

const { default: TalkEventBox } = await import('./TalkEventBox');
const { default: EventForm } = await import('./EventForm');
const { default: useEventEditor } = await import('./useEventEditor');
const { EVENT_MADE_NOTE, SERVER_NOT_UPDATED, TALK_NEEDS_DETAILS_NOTE, autoEventNotice } =
  await import('./talkEvents');

const TALK_ID = 'event-1700000000000';
const FOR_TALK = `cms/attend-events/for-talk/${TALK_ID}`;

const event = (over = {}) => ({
  id: 'attend_event_00000000-0000-4000-8000-000000000001',
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '2031-05-14',
  city: '',
  venue: '',
  venueAddress: '',
  websiteUrl: '',
  registrationUrl: '',
  sponsor: '',
  locationCoords: '',
  color: '',
  status: 'accepted',
  notes: '',
  keyDates: [],
  currency: '',
  priceWindows: [],
  costs: {
    registration: { estimate: null, actual: null, payer: '' },
    travel: { estimate: null, actual: null, payer: '' },
    hotel: { estimate: null, actual: null, payer: '' },
  },
  payer: 'undecided',
  approval: 'not_asked',
  reimbursementNotes: '',
  talks: [{ id: TALK_ID, sessionIds: ['example-session'], needsDetails: false }],
  needsDetails: false,
  etag: '"e1"',
  ...over,
});

const refusal = (status, code, message = '') => Object.assign(new Error(message), { status, code });

const renderBox = () =>
  render(
    <MemoryRouter>
      <TalkEventBox talkId={TALK_ID} />
    </MemoryRouter>
  );

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  sendJSON.mockReset();
});

describe('the Event box under a stored talk', () => {
  it('shows the event that holds the talk, linked, with the sessions it gives there', async () => {
    getJSON.mockResolvedValue({ ok: true, events: [event()] });
    renderBox();
    const link = await screen.findByRole('link', { name: 'Example Cloud Summit' });
    expect(getJSON).toHaveBeenCalledWith(FOR_TALK);
    expect(link).toHaveAttribute(
      'href',
      '/admin/events?event=attend_event_00000000-0000-4000-8000-000000000001'
    );
    expect(screen.getByText(/Talk accepted/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'example-session' })).toHaveAttribute(
      'href',
      '/admin/session-catalog?session=example-session'
    );
    expect(screen.queryByRole('button', { name: 'Make its event' })).not.toBeInTheDocument();
  });

  it('makes the event once, however often Make its event is pressed', async () => {
    getJSON.mockResolvedValue({ ok: true, events: [] });
    let resolve;
    postJSON.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      })
    );
    renderBox();
    const button = await screen.findByRole('button', { name: 'Make its event' });
    fireEvent.click(button);
    fireEvent.click(button);
    await act(async () =>
      resolve({ ok: true, created: true, event: event({ needsDetails: true }) })
    );
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith(FOR_TALK, {});
    expect(await screen.findByText(EVENT_MADE_NOTE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Example Cloud Summit' })).toBeInTheDocument();
  });

  it('asks for the details of a talk made from an event, and Done saves only that mark', async () => {
    const stale = event({ talks: [{ id: TALK_ID, sessionIds: [], needsDetails: true }] });
    getJSON.mockResolvedValue({ ok: true, events: [stale] });
    sendJSON.mockResolvedValue({
      ok: true,
      event: event({ talks: [{ id: TALK_ID, sessionIds: [], needsDetails: false }] }),
    });
    renderBox();
    expect(await screen.findByText(TALK_NEEDS_DETAILS_NOTE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(screen.queryByText(TALK_NEEDS_DETAILS_NOTE)).not.toBeInTheDocument()
    );
    const [[route, method, body]] = sendJSON.mock.calls;
    expect(route).toBe('cms/attend-events/attend_event_00000000-0000-4000-8000-000000000001');
    expect(method).toBe('PUT');
    expect(body.etag).toBe('"e1"');
    expect(body.fields.talks).toEqual([{ id: TALK_ID, sessionIds: [], needsDetails: false }]);
    expect(body.fields.name).toBe('Example Cloud Summit');
  });

  it('says so and reads again when the event changed in another tab', async () => {
    getJSON.mockResolvedValue({
      ok: true,
      events: [event({ talks: [{ id: TALK_ID, sessionIds: [], needsDetails: true }] })],
    });
    sendJSON.mockRejectedValue(refusal(409, 'CONFLICT', 'changed'));
    renderBox();
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed somewhere else/);
    expect(
      getJSON.mock.calls.filter(([route]) => route.startsWith('cms/attend-events'))
    ).toHaveLength(2);
  });

  it('stays usable against a server without the Events routes', async () => {
    getJSON.mockRejectedValue(refusal(404));
    renderBox();
    expect(await screen.findByText(SERVER_NOT_UPDATED)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make its event' })).not.toBeInTheDocument();
  });
});

describe('a new talk saved by the owner', () => {
  const stored = { refresh: vi.fn(async () => true), data: [] };
  const fillNew = (result) => {
    act(() => result.current.openManual());
    act(() =>
      result.current.setForm({
        ...result.current.form,
        _manualName: 'Example Dev Day',
        _manualDate: '2031-09-20',
      })
    );
  };

  it('gets its event made, once, and says so', async () => {
    postJSON.mockImplementation(async (route) =>
      route === 'upsertSpeakerEvent'
        ? { success: true }
        : { ok: true, created: true, event: event() }
    );
    const { result } = renderHook(() => useEventEditor(stored, { isOwner: true }));
    fillNew(result);
    await act(async () => result.current.save());
    const routes = postJSON.mock.calls.map(([route]) => route);
    expect(routes[0]).toBe('upsertSpeakerEvent');
    const [[, { docId }]] = postJSON.mock.calls;
    expect(routes.slice(1)).toEqual([`cms/attend-events/for-talk/${encodeURIComponent(docId)}`]);
    expect(result.current.eventNotice).toBe(`The talk was saved. ${EVENT_MADE_NOTE}`);
    expect(result.current.error).toBe('');
  });

  it('is still saved when its event cannot be made, and the note says what happened', async () => {
    postJSON.mockImplementation(async (route) => {
      if (route === 'upsertSpeakerEvent') return { success: true };
      throw refusal(404);
    });
    const { result } = renderHook(() => useEventEditor(stored, { isOwner: true }));
    fillNew(result);
    await act(async () => result.current.save());
    expect(result.current.isOpen).toBe(false);
    expect(result.current.error).toBe('');
    expect(result.current.eventNotice).toBe(autoEventNotice(null, refusal(404)));
    expect(result.current.eventNotice).toMatch(/server has not been updated for Events/);
  });

  it('makes no event for anyone but the owner, nor for a talk saved again', async () => {
    postJSON.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useEventEditor(stored));
    expect(result.current.isOwner).toBe(false);
    fillNew(result);
    await act(async () => result.current.save());
    act(() =>
      result.current.openEditManual({ _docId: 'event-1', name: 'Example', date: '2031-01-01' })
    );
    await act(async () => result.current.save());
    expect(postJSON.mock.calls.every(([route]) => route === 'upsertSpeakerEvent')).toBe(true);
    expect(result.current.eventNotice).toBe('');
  });
});

describe('who sees the Event box', () => {
  const stored = { refresh: vi.fn(async () => true), data: [] };
  function Harness({ isOwner }) {
    const editor = useEventEditor(stored, { isOwner });
    if (!editor.isOpen) {
      return (
        <button
          type="button"
          onClick={() =>
            editor.openEditManual({ _docId: TALK_ID, name: 'Example Dev Day', date: '2031-09-20' })
          }
        >
          Open the talk
        </button>
      );
    }
    return <EventForm editor={editor} />;
  }
  const open = (isOwner) => {
    render(
      <MemoryRouter>
        <Harness isOwner={isOwner} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the talk' }));
  };

  it('is shown under a stored talk to the owner', async () => {
    getJSON.mockResolvedValue({ ok: true, events: [] });
    open(true);
    expect(await screen.findByRole('region', { name: 'Event' })).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith(FOR_TALK);
  });

  it('is not shown to an editor, and reads nothing about events', () => {
    open(false);
    expect(screen.queryByRole('region', { name: 'Event' })).not.toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });
});
