/**
 * /admin/events (#2228), events and talks as one system: an event's profile
 * (sponsor, map position, colour), its talks on Speaking and the sessions
 * from the Session Catalog given there, "I am speaking at this event" making
 * the talk as the event is saved, and the notes that ask for the details
 * until the owner presses Done. Every value is made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EventsPage from './EventsPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

const ID = 'attend_event_00000000-0000-4000-8000-000000000001';
const TALK = 'event-1700000000000';

function makeEvent(over = {}) {
  return {
    id: ID,
    name: 'Example Cloud Summit',
    startDate: '2031-05-12',
    endDate: '',
    city: 'Exampleville',
    venue: '',
    venueAddress: '',
    websiteUrl: '',
    registrationUrl: '',
    sponsor: 'Example Sponsor',
    locationCoords: '41.88, -87.63',
    color: 'teal',
    status: 'submitted',
    notes: '',
    keyDates: [{ label: 'Decision expected', date: '2031-03-01' }],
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
    talks: [{ id: TALK, sessionIds: ['example-session'], needsDetails: true }],
    needsDetails: true,
    tripItems: [],
    etag: '"e1"',
    ...over,
  };
}

let stored;
beforeEach(() => {
  vi.clearAllMocks();
  stored = makeEvent();
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/attend-events') return { ok: true, events: [stored], total: 1 };
    if (route === 'cms/speakerevents')
      return { items: [{ id: TALK, eventName: 'Example Dev Day', date: '2031-05-12' }] };
    if (route === 'cms/session-catalog')
      return { items: [{ catalogId: 'example-session', title: 'Example Session Title' }] };
    throw Object.assign(new Error('Not found'), { status: 404, code: 'NOT_FOUND' });
  });
});

const renderPage = (path = `/admin/events?event=${ID}`) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/events" element={<EventsPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('Events and talks as one system', () => {
  it('shows the profile, the talk and its library session, each linking to its page', async () => {
    renderPage();
    const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
    expect(within(article).getByText('Example Sponsor')).toBeInTheDocument();
    const map = within(article).getByRole('link', { name: /41.88, -87.63 on a map/ });
    expect(map.getAttribute('href')).toContain('mlat=41.88');
    expect(within(article).getByText('Teal')).toBeInTheDocument();
    expect(await within(article).findByRole('link', { name: /Example Dev Day/ })).toHaveAttribute(
      'href',
      `/admin/speaking?talk=${TALK}`
    );
    expect(within(article).getByRole('link', { name: 'Example Session Title' })).toHaveAttribute(
      'href',
      '/admin/session-catalog?session=example-session'
    );
    expect(within(article).getByText('Talk submitted', { exact: false })).toBeInTheDocument();
  });

  it('lists the events that still need details, and Done saves the flag off under the version on screen', async () => {
    sendJSON.mockImplementation(async (_route, _method, body) => ({
      ok: true,
      event: makeEvent({ ...body.fields, etag: '"e2"' }),
    }));
    renderPage();
    expect(await screen.findByText(/Still to fill in \(1\)/)).toBeInTheDocument();
    const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
    const eventNote = within(article)
      .getByText(/This event was made from a talk/)
      .closest('div');
    fireEvent.click(within(eventNote).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    const [[route, method, body]] = sendJSON.mock.calls;
    expect([route, method]).toEqual([`cms/attend-events/${ID}`, 'PUT']);
    expect(body.etag).toBe('"e1"');
    expect(body.fields.needsDetails).toBe(false);
    // The rest of the event goes back as it was.
    expect(body.fields.talks).toEqual(stored.talks);
    expect(body.fields.color).toBe('teal');
  });

  it('Done on a talk clears only that talk', async () => {
    sendJSON.mockResolvedValue({ ok: true, event: makeEvent({ etag: '"e2"' }) });
    renderPage();
    const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
    const talkNote = within(article)
      .getByText(/This talk was made on Speaking/)
      .closest('div');
    fireEvent.click(within(talkNote).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    const [[, , { fields }]] = sendJSON.mock.calls;
    expect(fields.talks).toEqual([
      { id: TALK, sessionIds: ['example-session'], needsDetails: false },
    ]);
    expect(fields.needsDetails).toBe(true);
  });

  it('a new event with "I am speaking at this event" ticked also makes its talk', async () => {
    const made = makeEvent({
      id: 'attend_event_00000000-0000-4000-8000-000000000002',
      name: 'Example Meetup',
      talks: [],
      needsDetails: false,
    });
    postJSON.mockImplementation(async (route) => {
      if (route === 'cms/attend-events') return { ok: true, event: made };
      return {
        ok: true,
        created: true,
        talkId: 'attend-00000000-0000-4000-8000-000000000002',
        event: { ...made, talks: [{ id: 'attend-x', sessionIds: [], needsDetails: true }] },
      };
    });
    renderPage('/admin/events');
    await screen.findByRole('list', { name: 'Events' });
    fireEvent.click(screen.getByRole('button', { name: /New event/ }));
    const form = screen.getByRole('form', { name: 'New event' });
    fireEvent.change(within(form).getByLabelText('Event name'), {
      target: { value: 'Example Meetup' },
    });
    fireEvent.change(within(form).getByLabelText('First day'), { target: { value: '2031-06-01' } });
    fireEvent.change(within(form).getByLabelText('Sponsor'), { target: { value: 'Example Co' } });
    fireEvent.change(within(form).getByLabelText('Map position'), {
      target: { value: '1.5, 2.5' },
    });
    fireEvent.change(within(form).getByLabelText('Colour on the Calendar'), {
      target: { value: 'amber' },
    });
    fireEvent.click(within(form).getByLabelText('I am speaking at this event'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save event' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(2));
    const [[route, body], [talkRoute]] = postJSON.mock.calls;
    expect(route).toBe('cms/attend-events');
    expect(body.fields).toMatchObject({
      sponsor: 'Example Co',
      locationCoords: '1.5, 2.5',
      color: 'amber',
    });
    // The tick is the form's own choice, never a stored field.
    expect(body.fields).not.toHaveProperty('makeTalk');
    expect(talkRoute).toBe(
      'cms/attend-events/attend_event_00000000-0000-4000-8000-000000000002/talk'
    );
    expect(await screen.findByText(/Its talk was made on Speaking/)).toBeInTheDocument();
  });

  it('keeps the saved event and says so when its talk cannot be made', async () => {
    const made = makeEvent({ id: 'attend_event_00000000-0000-4000-8000-000000000003', talks: [] });
    postJSON.mockImplementation(async (route) => {
      if (route === 'cms/attend-events') return { ok: true, event: made };
      throw Object.assign(new Error('Not found'), { status: 404 });
    });
    renderPage('/admin/events');
    await screen.findByRole('list', { name: 'Events' });
    fireEvent.click(screen.getByRole('button', { name: /New event/ }));
    const form = screen.getByRole('form', { name: 'New event' });
    fireEvent.change(within(form).getByLabelText('Event name'), { target: { value: 'Example' } });
    fireEvent.change(within(form).getByLabelText('First day'), { target: { value: '2031-06-01' } });
    fireEvent.click(within(form).getByLabelText('I am speaking at this event'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save event' }));
    expect(await screen.findByText(/its talk could not be made on Speaking/)).toBeInTheDocument();
  });

  it('an event with no talk offers to make one, once per press', async () => {
    stored = makeEvent({ talks: [], needsDetails: false });
    let release;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, created: true, talkId: 'attend-x', event: stored });
        })
    );
    renderPage();
    const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
    const button = within(article).getByRole('button', { name: 'Make its talk on Speaking' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON.mock.calls[0][0]).toBe(`cms/attend-events/${ID}/talk`);
    release();
  });

  it('still shows an event from a server that sends no talks, colour or profile fields', async () => {
    const older = makeEvent();
    for (const field of ['talks', 'color', 'sponsor', 'locationCoords', 'needsDetails']) {
      delete older[field];
    }
    stored = older;
    renderPage();
    const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
    expect(within(article).getByText('No talk at this event.')).toBeInTheDocument();
    expect(screen.queryByText(/Still to fill in/)).not.toBeInTheDocument();
  });
});
