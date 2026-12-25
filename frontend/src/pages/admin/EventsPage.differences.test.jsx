/**
 * /admin/events: an event and its talk on Speaking each keep their own day
 * and web page, so one can be corrected and the other left behind. The event
 * says so beside the talk, with a button for each direction. Every value is
 * made up.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const NOTE = /The talk on Speaking says/;

function makeEvent(over = {}) {
  return {
    id: ID,
    name: 'Example Cloud Summit',
    startDate: '2031-05-12',
    endDate: '',
    city: 'Exampleville',
    venue: 'Example Hall',
    venueAddress: '',
    websiteUrl: 'https://summit.example/2031',
    registrationUrl: '',
    sponsor: '',
    locationCoords: '',
    color: '',
    status: 'submitted',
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
    talks: [{ id: TALK, sessionIds: [], needsDetails: false }],
    needsDetails: false,
    tripItems: [],
    etag: '"e1"',
    ...over,
  };
}

const makeTalk = (over = {}) => ({
  id: TALK,
  eventName: 'Example Dev Day',
  date: '2031-03-14',
  // Worded the way a talk words a place, never the way the event does.
  location: 'Exampleville',
  eventUrl: 'https://summit.example/2031/',
  _etag: '"t1"',
  ...over,
});

let stored;
let talks;
beforeEach(() => {
  vi.clearAllMocks();
  stored = makeEvent();
  talks = [makeTalk()];
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/attend-events') return { ok: true, events: [stored], total: 1 };
    if (route === 'cms/speakerevents') {
      if (!talks) throw Object.assign(new Error('Unavailable'), { status: 503 });
      return { items: talks };
    }
    if (route === 'cms/session-catalog') return { items: [] };
    throw Object.assign(new Error('Not found'), { status: 404, code: 'NOT_FOUND' });
  });
});

/** Open the event and wait until Speaking's list has been read and drawn. */
async function openEvent(talkLink = /Example Dev Day/) {
  render(
    <MemoryRouter initialEntries={[`/admin/events?event=${ID}`]}>
      <Routes>
        <Route path="/admin/events" element={<EventsPage />} />
      </Routes>
    </MemoryRouter>
  );
  const article = await screen.findByRole('article', { name: 'Example Cloud Summit' });
  await within(article).findByRole('link', { name: talkLink });
  // A talk with no name to show reads the same before and after the list is in: let the read land.
  await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/speakerevents'));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return article;
}

describe('An event whose talk says something else', () => {
  it('says which day each has, beside the talk', async () => {
    const article = await openEvent();
    const note = within(article).getByText(NOTE).closest('[role="note"]');
    expect(note).toHaveTextContent(
      'The talk on Speaking says Mar 14, 2031. This event says May 12, 2031.'
    );
    expect(note).toHaveTextContent('Reminders and trip items keep their own dates.');
    expect(note).not.toHaveTextContent('moves the whole event');
    expect(note).toHaveTextContent(
      'If the talk is shown on the public site, a change to it appears there at the next Publish on Speaking.'
    );
    // The web pages differ only by a closing slash, and the names and places
    // are worded differently: none of those is a difference.
    expect(within(article).getAllByRole('note')).toHaveLength(1);
  });

  it('"Use … here" saves the event with the talk day, under the version on screen', async () => {
    sendJSON.mockImplementation(async (_route, _method, body) => ({
      ok: true,
      event: makeEvent({ ...body.fields, etag: '"e2"' }),
    }));
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Use Mar 14, 2031 here' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    const [[route, method, body]] = sendJSON.mock.calls;
    expect([route, method]).toEqual([`cms/attend-events/${ID}`, 'PUT']);
    expect(body.etag).toBe('"e1"');
    expect(body.fields.startDate).toBe('2031-03-14');
    // The rest of the event goes back as it was, and the talk is not written.
    expect(body.fields.websiteUrl).toBe('https://summit.example/2031');
    expect(body.fields.talks).toEqual(stored.talks);
    expect(postJSON).not.toHaveBeenCalled();
    await waitFor(() => expect(within(article).queryByText(NOTE)).not.toBeInTheDocument());
  });

  it('a longer event moves whole and keeps its length', async () => {
    stored = makeEvent({ endDate: '2031-05-14' });
    sendJSON.mockResolvedValue({ ok: true, event: stored });
    const article = await openEvent();
    const note = within(article).getByText(NOTE).closest('[role="note"]');
    expect(note).toHaveTextContent('This event says May 12, 2031 to May 14, 2031.');
    expect(note).toHaveTextContent(
      "Using the talk's day here moves the whole event and keeps its length. Reminders and trip items keep their own dates."
    );
    fireEvent.click(within(article).getByRole('button', { name: 'Use Mar 14, 2031 here' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    const [[, , { fields }]] = sendJSON.mock.calls;
    expect([fields.startDate, fields.endDate]).toEqual(['2031-03-14', '2031-03-16']);
  });

  it('"Use … on Speaking" sends Speaking\'s own save one field and the talk version, then reads the talks again', async () => {
    postJSON.mockImplementation(async () => {
      talks = [makeTalk({ date: '2031-05-12', _etag: '"t2"' })];
      return { success: true, docId: TALK };
    });
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Use May 12, 2031 on Speaking' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    expect(postJSON.mock.calls[0]).toEqual([
      'upsertSpeakerEvent',
      { docId: TALK, data: { date: '2031-05-12' }, merge: true, ifMatch: '"t1"' },
    ]);
    // The event itself is not saved.
    expect(sendJSON).not.toHaveBeenCalled();
    await waitFor(() => expect(within(article).queryByText(NOTE)).not.toBeInTheDocument());
    // Said in words too, because the note and the pressed button are gone.
    expect(within(article).getByRole('status')).toHaveTextContent(
      'The talk on Speaking now says May 12, 2031.'
    );
  });

  // The first press draws both buttons as busy, which is what stops the second here.
  it('a second press while the talk is being saved sends nothing more', async () => {
    let release;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ success: true });
        })
    );
    const article = await openEvent();
    const button = within(article).getByRole('button', { name: 'Use May 12, 2031 on Speaking' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(within(article).getByRole('button', { name: 'Use Mar 14, 2031 here' })).toBeDisabled();
    release();
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('says so when the talk was changed on Speaking meanwhile, and shows it as it is now', async () => {
    postJSON.mockImplementation(async () => {
      talks = [makeTalk({ date: '2031-04-01', _etag: '"t2"' })];
      throw Object.assign(new Error('Precondition failed'), { status: 412 });
    });
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Use May 12, 2031 on Speaking' }));
    expect(await within(article).findByRole('alert')).toHaveTextContent(
      /changed or deleted on Speaking after this page read it, so nothing was saved/
    );
    expect(
      await within(article).findByText(/The talk on Speaking says Apr 1, 2031/)
    ).toBeInTheDocument();
  });

  it("any other refusal says the talk was not changed, in the page's own words", async () => {
    postJSON.mockRejectedValue(Object.assign(new Error('secret detail'), { status: 500 }));
    const article = await openEvent();
    fireEvent.click(within(article).getByRole('button', { name: 'Use May 12, 2031 on Speaking' }));
    const alert = await within(article).findByRole('alert');
    expect(alert).toHaveTextContent('The talk could not be changed.');
    expect(alert).not.toHaveTextContent('secret detail');
  });

  it('a talk record with no version gets a link to Speaking in place of the button', async () => {
    talks = [makeTalk({ _etag: undefined })];
    const article = await openEvent();
    const note = within(article).getByText(NOTE).closest('[role="note"]');
    expect(within(note).queryByRole('button', { name: /on Speaking/ })).not.toBeInTheDocument();
    expect(within(note).getByRole('link', { name: 'Change it on Speaking' })).toHaveAttribute(
      'href',
      `/admin/speaking?talk=${TALK}`
    );
    expect(within(note).getByRole('button', { name: 'Use Mar 14, 2031 here' })).toBeInTheDocument();
  });

  it('names another event web page, and takes either one', async () => {
    talks = [makeTalk({ date: '2031-05-12', eventUrl: 'https://summit.example/2032' })];
    sendJSON.mockResolvedValue({ ok: true, event: stored });
    postJSON.mockResolvedValue({ success: true });
    const article = await openEvent();
    const note = within(article)
      .getByText(/The talk on Speaking has another event web page:/)
      .closest('[role="note"]');
    expect(within(note).getByText('https://summit.example/2032')).toBeInTheDocument();
    fireEvent.click(within(article).getByRole('button', { name: "Use the talk's web page here" }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON.mock.calls[0][2].fields.websiteUrl).toBe('https://summit.example/2032');
    expect(sendJSON.mock.calls[0][2].fields.startDate).toBe('2031-05-12');
    // The buttons are busy while the event is being saved; the next press waits for that to end.
    const there = within(article).getByRole('button', {
      name: "Use this event's web page on Speaking",
    });
    await waitFor(() => expect(there).not.toBeDisabled());
    fireEvent.click(there);
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    expect(postJSON.mock.calls[0][1]).toEqual({
      docId: TALK,
      data: { eventUrl: 'https://summit.example/2031' },
      merge: true,
      ifMatch: '"t1"',
    });
  });
});

describe('A talk web page an event cannot keep', () => {
  it('offers only the other direction, and says why', async () => {
    talks = [
      makeTalk({ date: '2031-05-12', eventUrl: `https://summit.example/${'a'.repeat(500)}` }),
    ];
    const article = await openEvent();
    const note = within(article)
      .getByText(/The talk on Speaking has another event web page:/)
      .closest('[role="note"]');
    expect(note).toHaveTextContent('That address is not one an event can keep');
    expect(within(note).queryByRole('button', { name: /here$/ })).not.toBeInTheDocument();
    expect(
      within(note).getByRole('button', { name: "Use this event's web page on Speaking" })
    ).toBeInTheDocument();
  });
});

describe('An event with nothing to say about its talk', () => {
  it('shows no note when the two agree', async () => {
    talks = [makeTalk({ date: '2031-05-12' })];
    const article = await openEvent();
    expect(within(article).queryByRole('note')).not.toBeInTheDocument();
  });

  it('shows no note for a talk on a later day of a longer event', async () => {
    stored = makeEvent({ endDate: '2031-05-14' });
    talks = [makeTalk({ date: '2031-05-13T09:00:00Z' })];
    const article = await openEvent();
    expect(within(article).queryByRole('note')).not.toBeInTheDocument();
  });

  it('shows no note when the talks could not be read', async () => {
    talks = null;
    const article = await openEvent(/A talk on Speaking/);
    expect(within(article).getByRole('link', { name: /A talk on Speaking/ })).toBeInTheDocument();
    expect(within(article).queryByRole('note')).not.toBeInTheDocument();
  });

  it('shows no note when the talk is gone from Speaking', async () => {
    talks = [];
    const article = await openEvent(/A talk on Speaking/);
    expect(within(article).queryByRole('note')).not.toBeInTheDocument();
  });
});
