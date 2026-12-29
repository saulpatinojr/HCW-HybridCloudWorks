/**
 * The owner's events to attend on the admin Calendar (#2228): labelled
 * "attend" apart from talks ("speaking"), spread over their days, with trip
 * items and deadlines, and shown only to the owner. Every value is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { collectorsFor, createCalendarHandlers, OWNER_ONLY_SOURCES } from '../calendar.js';
import { COLLECTORS, collectSpeakingEvents } from '../calendar/collectors.js';
import { collectAttendEvents, eventHref, itemsOfEvent } from './collector.js';
import { CALENDAR_FIELDS, EVENT_DOC_TYPE } from './store.js';

const FROM = new Date('2031-05-01T00:00:00.000Z');
const TO = new Date('2031-06-01T00:00:00.000Z');
const ID = 'attend_event_00000000-0000-4000-8000-000000000001';

const eventDoc = (over = {}) => ({
  id: ID,
  configScope: 'admin_config',
  docType: EVENT_DOC_TYPE,
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '2031-05-14',
  city: 'Exampleville',
  status: 'registered',
  keyDates: [{ label: 'Registration closes', date: '2031-05-02' }],
  priceWindows: [
    { label: 'Early', amount: 100, endsOn: '2031-04-01' },
    { label: 'Standard', amount: 150, endsOn: '2031-05-05' },
  ],
  costs: { registration: { estimate: 150, actual: 150, payer: 'employer' } },
  payer: 'employer',
  tripItems: [
    { id: 'trip-1', title: 'Example flight out', date: '2031-05-11', time: '07:30', type: 'flight' },
    { id: 'trip-2', title: 'Out of window', date: '2031-07-01', type: 'hotel' },
  ],
  ...over,
});

const storeWith = (byContainer) => ({
  queryDocs: vi.fn(async (container) => byContainer[container] ?? []),
  readDoc: vi.fn(async () => null),
});

describe('collectAttendEvents', () => {
  it('answers the event over its days, its trip items and its deadlines, each labelled attend', async () => {
    const items = await collectAttendEvents({ store: storeWith({ admin_config: [eventDoc()] }), from: FROM, to: TO });
    const byId = Object.fromEntries(items.map((entry) => [entry.id, entry]));

    expect(byId[`attend:${ID}`]).toMatchObject({
      kind: 'attend',
      title: 'Example Cloud Summit',
      start: '2031-05-12T00:00:00.000Z',
      end: '2031-05-14T00:00:00.000Z',
      allDay: true,
      status: 'registered',
      href: eventHref(ID),
      meta: { mode: 'attend', label: 'ATTEND', part: 'event' },
    });
    expect(byId[`attend:${ID}:trip:trip-1`]).toMatchObject({
      kind: 'attend',
      title: 'Flight: Example flight out (Example Cloud Summit)',
      start: '2031-05-11T00:00:00.000Z',
      allDay: true,
      meta: { mode: 'attend', part: 'trip', tripType: 'flight', time: '07:30' },
    });
    expect(byId[`attend:${ID}:date:0`]).toMatchObject({
      kind: 'attend-deadline',
      title: 'Registration closes: Example Cloud Summit',
      status: 'deadline',
    });
    expect(byId[`attend:${ID}:price:1`]).toMatchObject({
      kind: 'attend-deadline',
      title: 'Standard price ends: Example Cloud Summit',
    });
    // Out of the window: the April price window and the July hotel night.
    expect(byId[`attend:${ID}:price:0`]).toBeUndefined();
    expect(byId[`attend:${ID}:trip:trip-2`]).toBeUndefined();
  });

  it('never puts a cost or a payer on an item', async () => {
    const items = await collectAttendEvents({ store: storeWith({ admin_config: [eventDoc()] }), from: FROM, to: TO });
    const text = JSON.stringify(items);
    expect(text).not.toContain('employer');
    expect(text).not.toContain('150');
  });

  it('makes the same items from the narrowed Calendar read as from the whole record', () => {
    const whole = eventDoc({
      tripItems: eventDoc().tripItems.map((trip) => ({ ...trip, notes: 'Made-up private note.', url: 'https://example.com/booking' })),
    });
    const narrowed = {
      ...Object.fromEntries(CALENDAR_FIELDS.map((field) => [field, whole[field]])),
      priceWindows: whole.priceWindows.map(({ label, endsOn }) => ({ label, endsOn })),
      tripItems: whole.tripItems.map(({ id, title, date, time, type }) => ({ id, title, date, time, type })),
    };
    expect(itemsOfEvent(narrowed, { from: FROM, to: TO })).toEqual(itemsOfEvent(whole, { from: FROM, to: TO }));
  });

  it('shows an event that began before the window while it is still on', () => {
    const items = itemsOfEvent(eventDoc({ startDate: '2031-04-29', endDate: '2031-05-02' }), { from: FROM, to: TO });
    expect(items.some((entry) => entry.id === `attend:${ID}`)).toBe(true);
  });

  it('shows a declined event, marked so, without its trip items or deadlines', () => {
    const items = itemsOfEvent(eventDoc({ status: 'declined' }), { from: FROM, to: TO });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'attend', status: 'declined' });
  });

  it('skips a stored row that is not an event, or has no name or start', async () => {
    const rows = [
      eventDoc({ name: '' }),
      { ...eventDoc(), docType: 'something_else' },
      { ...eventDoc(), id: 'credential_register' },
    ];
    const items = await collectAttendEvents({ store: storeWith({ admin_config: rows }), from: FROM, to: TO });
    expect(items).toEqual([]);
  });

  it('is labelled apart from a talk on the same day', async () => {
    const store = storeWith({
      admin_config: [eventDoc()],
      speakerevents: [{ id: 'talk-1', eventName: 'Example Talk Day', date: '2031-05-12', status: 'accepted' }],
    });
    const attend = await collectAttendEvents({ store, from: FROM, to: TO });
    const speak = await collectSpeakingEvents({ store, from: FROM, to: TO });
    const sameDay = [...attend, ...speak].filter((entry) => entry.start === '2031-05-12T00:00:00.000Z');
    expect(sameDay.map((entry) => entry.kind).sort()).toEqual(['attend', 'speaking']);
  });

  it('is one of the Calendar sources', () => {
    expect(COLLECTORS.attend).toBe(collectAttendEvents);
    expect(OWNER_ONLY_SOURCES).toMatchObject({ attend: 'super_admin' });
  });
});

describe('the Calendar read keeps the owner\'s events to the owner', () => {
  it('runs the attend source for the owner only', () => {
    const collectors = { content: vi.fn(), attend: vi.fn() };
    expect(Object.keys(collectorsFor({ role: 'super_admin', user: { oid: 'o' } }, collectors))).toEqual(['content', 'attend']);
    for (const role of ['viewer', 'editor', 'publisher', null, undefined, 'SUPER-ADMIN']) {
      expect(Object.keys(collectorsFor({ role, user: { oid: 'o' } }, collectors))).toEqual(['content']);
    }
    // An agent key never, whatever role its row acts as.
    expect(Object.keys(collectorsFor({ role: 'super_admin', user: { agent: 'koda' } }, collectors))).toEqual(['content']);
  });

  const request = () => ({
    query: { get: (k) => ({ from: FROM.toISOString(), to: TO.toISOString() })[k] ?? null },
  });
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const guardAs = (role, user = { oid: 'u1' }) => ({
    requireRole: vi.fn(async () => ({ user, role, error: null })),
  });

  it('an editor reading the Calendar gets no attend items; the owner does', async () => {
    const store = storeWith({ admin_config: [eventDoc()] });
    const collectors = { attend: collectAttendEvents };
    const asEditor = await createCalendarHandlers({ guard: guardAs('editor'), store, collectors }).read(request(), context);
    expect(JSON.parse(asEditor.body).items).toEqual([]);
    expect(store.queryDocs).not.toHaveBeenCalled();

    const asOwner = await createCalendarHandlers({ guard: guardAs('super_admin'), store, collectors }).read(request(), context);
    const kinds = JSON.parse(asOwner.body).items.map((entry) => entry.kind);
    expect(kinds).toContain('attend');
    expect(kinds).toContain('attend-deadline');
  });
});
