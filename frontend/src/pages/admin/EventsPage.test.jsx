/**
 * /admin/events (#2228): the list, opening an event from `?event=`, making
 * one with its costs and who pays, adding and removing a trip item, a
 * conflict from another tab, a server that is not deployed yet, and the
 * owner-only role. Every value is made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EventsPage from './EventsPage';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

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
const refusal = (status, code, message) => Object.assign(new Error(message), { status, code });

function makeEvent(over = {}) {
  return {
    id: ID,
    name: 'Example Cloud Summit',
    startDate: '2031-05-12',
    endDate: '2031-05-14',
    city: 'Exampleville',
    venue: 'Example Hall',
    venueAddress: '1 Example Street',
    websiteUrl: 'https://example.com/summit',
    registrationUrl: 'https://example.com/summit/register',
    status: 'registered',
    notes: '',
    keyDates: [{ label: 'Registration closes', date: '2031-04-30' }],
    currency: 'USD',
    priceWindows: [{ label: 'Early', amount: 100, endsOn: '2031-02-01' }],
    costs: {
      registration: { estimate: 150, actual: 150, payer: '' },
      travel: { estimate: 400, actual: null, payer: 'self' },
      hotel: { estimate: 600, actual: 640, payer: '' },
    },
    payer: 'employer',
    approval: 'asked',
    reimbursementNotes: '',
    tripItems: [
      {
        id: 'trip-1',
        title: 'Example flight out',
        date: '2031-05-11',
        time: '07:30',
        type: 'flight',
        notes: '',
        url: '',
      },
    ],
    createdAt: '2030-01-01T00:00:00.000Z',
    updatedAt: '2030-01-01T00:00:00.000Z',
    etag: '"e1"',
    ...over,
  };
}

function renderPage({ role = null, path = '/admin/events' } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/admin/events"
          element={
            <AdminRoleProvider value={role}>
              <EventsPage />
            </AdminRoleProvider>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

let stored;
beforeEach(() => {
  vi.clearAllMocks();
  stored = makeEvent();
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/attend-events') return { ok: true, events: [stored], total: 1 };
    throw refusal(404, 'NOT_FOUND', 'That event no longer exists.');
  });
});

const openEvent = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Example Cloud Summit/ }));
  return screen.findByRole('article', { name: 'Example Cloud Summit' });
};

describe('EventsPage', () => {
  it('says it is private and lists the events from the site’s own API', async () => {
    renderPage();
    expect(screen.getByRole('note')).toHaveTextContent(/Nothing here is shown on the public site/);
    const list = await screen.findByRole('list', { name: 'Events' });
    expect(within(list).getByText('Example Cloud Summit')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/attend-events');
  });

  it('shows costs, estimate beside actual, and who pays each line', async () => {
    renderPage();
    const article = await openEvent();
    const table = within(article).getByRole('table', { name: 'Costs' });
    const hotel = within(table).getByRole('row', { name: /Hotel/ });
    expect(hotel).toHaveTextContent('$600.00');
    expect(hotel).toHaveTextContent('$640.00');
    expect(hotel).toHaveTextContent('My employer');
    expect(within(table).getByRole('row', { name: /Travel/ })).toHaveTextContent('Me personally');
    expect(within(table).getByRole('row', { name: /Total/ })).toHaveTextContent('$1,150.00');
    expect(within(article).getByText(/Asked, waiting/)).toBeInTheDocument();
    // The event's own links are data, opened in a new tab.
    const site = within(article).getByRole('link', { name: /Event web page/ });
    expect(site).toHaveAttribute('href', 'https://example.com/summit');
    expect(site).toHaveAttribute('target', '_blank');
  });

  it('opens the event named by ?event= (the Calendar links that way)', async () => {
    renderPage({ path: `/admin/events?event=${ID}` });
    expect(
      await screen.findByRole('article', { name: 'Example Cloud Summit' })
    ).toBeInTheDocument();
  });

  it('makes a new event with its cost and who-pays fields', async () => {
    postJSON.mockImplementation(async (route, body) => ({
      ok: true,
      event: makeEvent({
        id: 'attend_event_00000000-0000-4000-8000-000000000002',
        name: body.fields.name,
        tripItems: [],
      }),
    }));
    renderPage();
    await screen.findByRole('list', { name: 'Events' });
    fireEvent.click(screen.getByRole('button', { name: /New event/ }));
    const form = screen.getByRole('form', { name: 'New event' });
    fireEvent.change(within(form).getByLabelText('Event name'), {
      target: { value: 'Example Meetup' },
    });
    fireEvent.change(within(form).getByLabelText('First day'), { target: { value: '2031-06-01' } });
    fireEvent.change(within(form).getByLabelText('Hotel: estimate'), { target: { value: '320' } });
    fireEvent.change(within(form).getByLabelText('Hotel: who pays'), {
      target: { value: 'business' },
    });
    fireEvent.change(within(form).getByLabelText('Who pays for this event'), {
      target: { value: 'organizer' },
    });
    fireEvent.change(within(form).getByLabelText('Approval to have it paid'), {
      target: { value: 'approved' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save event' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    const [[route, body]] = postJSON.mock.calls;
    expect(route).toBe('cms/attend-events');
    expect(body.fields).toMatchObject({
      name: 'Example Meetup',
      startDate: '2031-06-01',
      payer: 'organizer',
      approval: 'approved',
      costs: { hotel: { estimate: 320, actual: null, payer: 'business' } },
    });
    expect(await screen.findByRole('article', { name: 'Example Meetup' })).toBeInTheDocument();
  });

  it('adds a trip item under the event and removes one', async () => {
    postJSON.mockImplementation(async (route, body) => {
      stored = makeEvent({
        tripItems: [
          ...stored.tripItems,
          { id: 'trip-2', notes: '', url: '', time: '', ...body.fields },
        ],
      });
      return { ok: true, event: stored };
    });
    sendJSON.mockImplementation(async () => {
      stored = makeEvent({ tripItems: stored.tripItems.filter((item) => item.id !== 'trip-1') });
      return { ok: true, event: stored };
    });
    renderPage();
    const article = await openEvent();
    expect(within(article).getByText(/Flight: Example flight out/)).toBeInTheDocument();

    fireEvent.click(within(article).getByRole('button', { name: /Add a trip item/ }));
    const form = within(article).getByRole('form', { name: 'New trip item' });
    fireEvent.change(within(form).getByLabelText('What'), {
      target: { value: 'Example team dinner' },
    });
    fireEvent.change(within(form).getByLabelText('Kind'), { target: { value: 'dinner' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save trip item' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(`cms/attend-events/${ID}/trip-items`, {
        fields: {
          title: 'Example team dinner',
          date: '2031-05-12',
          time: '',
          type: 'dinner',
          notes: '',
          url: '',
        },
      })
    );
    expect(await within(article).findByText(/Dinner: Example team dinner/)).toBeInTheDocument();

    fireEvent.click(within(article).getByRole('button', { name: 'Delete Example flight out' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(`cms/attend-events/${ID}/trip-items/trip-1`, 'DELETE')
    );
    await waitFor(() =>
      expect(within(article).queryByText(/Example flight out/)).not.toBeInTheDocument()
    );
  });

  it('keeps the typing and offers a reload when another tab saved first', async () => {
    sendJSON.mockRejectedValue(
      refusal(
        409,
        'CONFLICT',
        'This event was changed somewhere else since the page read it, so nothing was saved.'
      )
    );
    renderPage();
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Edit event' }));
    const form = screen.getByRole('form', { name: 'Edit event' });
    fireEvent.change(within(form).getByLabelText('Notes'), { target: { value: 'Made-up note' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
    expect(sendJSON.mock.calls[0][2].etag).toBe('"e1"');
    expect(within(form).getByLabelText('Notes')).toHaveValue('Made-up note');
  });

  it('saves under the version the form was opened on, even after a refresh', async () => {
    sendJSON.mockResolvedValue({ ok: true, event: makeEvent({ etag: '"e3"' }) });
    renderPage();
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Edit event' }));
    // Another tab saved; a refresh brings the newer version into the list.
    stored = makeEvent({ etag: '"e2"', name: 'Example Cloud Summit' });
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() =>
      expect(getJSON.mock.calls.filter(([route]) => route === 'cms/attend-events')).toHaveLength(2)
    );
    const form = screen.getByRole('form', { name: 'Edit event' });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON.mock.calls[0][0]).toBe(`cms/attend-events/${ID}`);
    expect(sendJSON.mock.calls[0][2].etag).toBe('"e1"');
  });

  it('says the server is not deployed yet when the route is missing', async () => {
    getJSON.mockRejectedValue(refusal(404, undefined, 'Not found'));
    renderPage();
    expect(
      await screen.findByText(/The server has not been updated for Events yet/)
    ).toBeInTheDocument();
  });

  it('is the owner’s alone: anyone below super_admin sees no events', async () => {
    renderPage({ role: 'publisher' });
    expect(screen.getByText(/Events is the owner's alone/)).toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });
});
