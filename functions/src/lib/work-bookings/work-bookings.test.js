/** The meetings booked in Microsoft Bookings: settings, the read, the Calendar source and the routes. Every person is made up. */
import { describe, expect, it, vi } from 'vitest';
import { CALENDAR_KINDS, COLLECTORS, collectorsFor } from '../calendar.js';
import { SOURCES as OUTLOOK_SOURCES } from '../outlook-calendar/blocks.js';
import { collectBookings, isBooking } from './collector.js';
import { createWorkBookingsHandlers } from './handlers.js';
import { BookingsReadError, readMeetings } from './microsoft.js';
import { FIRST_NAMES, parseSettings, saveSettings } from './settings.js';

const MAILBOX = 'owner@example.com';
const SET = { id: 'work_bookings', enabled: true, mailbox: MAILBOX, names: [...FIRST_NAMES], _etag: '"1"' };
const FROM = new Date('2027-01-01T00:00:00.000Z');
const TO = new Date('2027-02-01T00:00:00.000Z');

const meeting = (over = {}) => ({
  id: 'm1',
  subject: '30 minutes meeting',
  start: { dateTime: '2027-01-05T15:00:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2027-01-05T15:30:00.0000000', timeZone: 'UTC' },
  isAllDay: false,
  isCancelled: false,
  attendees: [
    { emailAddress: { name: 'The Owner', address: 'Owner@Example.com' } },
    { emailAddress: { name: 'Example Guest', address: 'guest@example.org' } },
  ],
  ...over,
});
const PRIVATE = meeting({ id: 'm2', subject: 'PRIVATE-REVIEW-31c' });

const storeWith = (doc = SET) => ({
  readDoc: vi.fn(async () => doc),
  createDoc: vi.fn(async (_c, next) => next),
  replaceDocIfMatch: vi.fn(async (_c, next) => next),
  upsertDoc: vi.fn(async (_c, next) => next),
});

describe('isBooking', () => {
  it.each([
    ['its own name', '30 minutes meeting', true],
    ['another case and spacing', ' 30  Minutes MEETING ', true],
    ['the guest in the title', 'Example Guest: 15 minutes meeting', true],
    ['another meeting', 'Team review', false],
    ['no title', null, false],
  ])('%s', (_case, subject, expected) => {
    expect(isBooking(meeting({ subject }), FIRST_NAMES)).toBe(expected);
  });

  it('leaves out one that was cancelled', () => {
    expect(isBooking(meeting({ isCancelled: true }), FIRST_NAMES)).toBe(false);
  });
});

describe('the Calendar source', () => {
  it('shows a booking with its guest and its hours, and nothing of the other meetings', async () => {
    const read = vi.fn(async () => [meeting(), PRIVATE]);
    const items = await collectBookings({ store: storeWith(), from: FROM, to: TO, read });
    expect(read).toHaveBeenCalledWith({ mailbox: MAILBOX, from: FROM, to: TO });
    expect(items).toEqual([
      {
        id: 'booking:m1',
        kind: 'booking',
        title: '30 minutes meeting: Example Guest',
        start: '2027-01-05T15:00:00.000Z',
        end: '2027-01-05T15:30:00.000Z',
        allDay: false,
        status: 'booked',
        href: '/admin/calendar?tab=outside#bookings',
        sourceId: 'm1',
        sourceCollection: 'admin_config',
        meta: { guest: 'Example Guest', link: null },
      },
    ]);
  });

  it.each([
    ['https://outlook.office365.com/owa/?itemid=made-up', true],
    ['https://outlook.cloud.microsoft/calendar/item/made-up', true],
    ['http://outlook.office365.com/owa/', false],
    ['https://outlook.office365.com.example.org/', false],
    ['javascript:alert(1)', false],
    [undefined, false],
  ])('links to %s: %s', async (webLink, kept) => {
    const [one] = await collectBookings({ store: storeWith(), from: FROM, to: TO, read: async () => [meeting({ webLink })] });
    expect(one.meta.link).toBe(kept ? webLink : null);
  });

  it('does not say the guest twice, and copes with none', async () => {
    const read = async () => [
      meeting({ subject: '30 minutes meeting with Example Guest' }),
      meeting({ id: 'm3', attendees: undefined }),
      meeting({ id: 'm4', start: { dateTime: 'soon' } }),
    ];
    const items = await collectBookings({ store: storeWith(), from: FROM, to: TO, read });
    expect(items.map(({ title }) => title)).toEqual(['30 minutes meeting with Example Guest', '30 minutes meeting']);
  });

  it.each([
    ['nothing is saved', null],
    ['it is switched off', { ...SET, enabled: false }],
    ['there is no address', { ...SET, mailbox: '' }],
    ['there are no names', { ...SET, names: [] }],
  ])('asks Microsoft nothing while %s', async (_case, doc) => {
    const read = vi.fn();
    expect(await collectBookings({ store: storeWith(doc), from: FROM, to: TO, read })).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('is the owner’s alone, and never goes out to another calendar', () => {
    expect(CALENDAR_KINDS).toContain('booking');
    expect(COLLECTORS.booking).toBe(collectBookings);
    expect(collectorsFor({ role: 'super_admin', user: {} })).toHaveProperty('booking');
    expect(collectorsFor({ role: 'publisher', user: {} })).not.toHaveProperty('booking');
    expect(collectorsFor({ role: 'super_admin', user: { agent: 'koda' } })).not.toHaveProperty('booking');
    expect(OUTLOOK_SOURCES).not.toContain('booking');
  });
});

describe('the read from Microsoft', () => {
  const credential = { getToken: vi.fn(async () => ({ token: 'made-up-token' })) };
  const answerWith = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const ask = (fetch, over = {}) => readMeetings({ mailbox: MAILBOX, from: FROM, to: TO, fetch, credential, ...over });

  it('asks for one calendar and only the fields it uses, and reads every page', async () => {
    const more = 'https://graph.microsoft.com/v1.0/next';
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(answerWith(200, { value: [meeting()], '@odata.nextLink': more }))
      .mockResolvedValueOnce(answerWith(200, { value: [PRIVATE] }));
    expect(await ask(fetch)).toHaveLength(2);
    const address = new URL(fetch.mock.calls[0][0]);
    expect(address.origin + address.pathname).toBe('https://graph.microsoft.com/v1.0/users/owner%40example.com/calendarView');
    expect(address.searchParams.get('$select')).toBe('id,subject,start,end,isAllDay,isCancelled,attendees,webLink');
    expect(address.searchParams.get('startDateTime')).toBe(FROM.toISOString());
    expect(fetch.mock.calls[0][1].headers.Prefer).toBe('outlook.timezone="UTC"');
    expect(fetch.mock.calls[1][0]).toBe(more);
    expect(credential.getToken).toHaveBeenCalledWith('https://graph.microsoft.com/.default');
  });

  it('never sends the token anywhere but Microsoft Graph', async () => {
    const fetch = vi.fn().mockResolvedValue(answerWith(200, { value: [], '@odata.nextLink': 'https://graph.microsoft.com.example.org/v1.0/x' }));
    await expect(ask(fetch)).rejects.toThrow('an address this site does not use');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('stops after five pages', async () => {
    const fetch = vi.fn().mockResolvedValue(answerWith(200, { value: [meeting()], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/again' }));
    expect(await ask(fetch)).toHaveLength(5);
  });

  it.each([
    [401, 'NOT_ALLOWED'],
    [403, 'NOT_ALLOWED'],
    [404, 'NO_MAILBOX'],
    [429, 'BUSY'],
    [503, 'MICROSOFT_FAILED'],
  ])('says HTTP %i in its own words, as %s', async (status, code) => {
    const fetch = vi.fn().mockResolvedValue(answerWith(status, { error: { message: `Microsoft words about ${MAILBOX}` } }));
    const error = await ask(fetch).catch((thrown) => thrown);
    expect(error).toBeInstanceOf(BookingsReadError);
    expect(error).toMatchObject({ code, status: 502, upstream: status });
    expect(error.message).not.toMatch(/Microsoft words|owner@/);
  });

  it.each([
    ['UNREACHABLE', vi.fn().mockRejectedValue(new Error('socket for owner@example.com')), credential],
    ['MICROSOFT_FAILED', vi.fn().mockResolvedValue(answerWith(200, {})), credential],
    ['NO_IDENTITY', vi.fn(), { getToken: vi.fn().mockRejectedValue(new Error('no identity here')) }],
    ['NO_IDENTITY', vi.fn(), { getToken: vi.fn().mockResolvedValue(null) }],
  ])('answers %s when there is no usable answer', async (code, fetch, identity) => {
    await expect(ask(fetch, { credential: identity })).rejects.toMatchObject({ code });
  });
});

describe('the settings', () => {
  it('trims, and drops blanks and doubles', () => {
    expect(parseSettings({ mailbox: ' owner@example.com ', names: [' Coffee  chat', '', 'coffee chat', 'Review'] })).toEqual({
      mailbox: 'owner@example.com',
      names: ['coffee chat', 'Review'],
    });
  });

  it.each([
    [null],
    [[]],
    [{}],
    [{ other: 1 }],
    [{ constructor: 1 }],
    [{ enabled: 'yes' }],
    [{ mailbox: 'not an address' }],
    [{ mailbox: 'a@b.com/../users' }],
    [{ mailbox: 'a@b.com, c@d.com' }],
    [{ names: 'one' }],
    [{ names: [1] }],
    [{ names: ['x'.repeat(121)] }],
    [{ names: Array.from({ length: 21 }, (_, n) => `name ${n}`) }],
  ])('refuses %j', (body) => {
    expect(() => parseSettings(body)).toThrow(expect.objectContaining({ code: 'INVALID', status: 400 }));
  });

  it('makes the document the first time, with the names Bookings starts with', async () => {
    const store = storeWith(null);
    const saved = await saveSettings(store, { mailbox: MAILBOX });
    expect(saved).toMatchObject({ id: 'work_bookings', configScope: 'admin_config', enabled: false, mailbox: MAILBOX, names: FIRST_NAMES });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('cannot be on without an address and a name', async () => {
    await expect(saveSettings(storeWith(null), { enabled: true })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(saveSettings(storeWith(), { names: [] })).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('writes again over what somebody else wrote, and gives up after four tries', async () => {
    const lost = Object.assign(new Error('precondition'), { code: 412 });
    const store = storeWith();
    store.replaceDocIfMatch.mockRejectedValueOnce(lost);
    expect(await saveSettings(store, { enabled: false })).toMatchObject({ enabled: false });
    store.replaceDocIfMatch.mockRejectedValue(lost);
    await expect(saveSettings(store, { enabled: false })).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    store.replaceDocIfMatch.mockRejectedValue(new Error('database away'));
    await expect(saveSettings(store, { enabled: false })).rejects.toThrow('database away');
  });
});

describe('the routes', () => {
  const context = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
  const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner-1' }, role: 'super_admin' })) };
  const setUp = (over = {}) => {
    const store = over.store || storeWith();
    const read = over.read || vi.fn(async () => [meeting(), PRIVATE]);
    return { store, read, h: createWorkBookingsHandlers({ guard, store, read, now: () => FROM, uuid: () => 'fixed' }) };
  };
  const request = (body) => ({ method: 'PUT', headers: new Headers(), text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => new TextEncoder().encode(body).buffer, body: new Response(body).body });
  const bodyOf = (res) => JSON.parse(res.body);

  it('reads the settings and nothing else of the document', async () => {
    const res = await setUp().h.read({}, context);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(bodyOf(res)).toEqual({ ok: true, bookings: { enabled: true, mailbox: MAILBOX, names: [...FIRST_NAMES] } });
  });

  it('saves, and the audit row names the settings and no address', async () => {
    const { h, store } = setUp();
    const res = await h.save(request(JSON.stringify({ mailbox: 'other@example.com' })), context);
    expect(res.status).toBe(200);
    expect(bodyOf(res).bookings.mailbox).toBe('other@example.com');
    const [container, row] = store.upsertDoc.mock.calls[0];
    expect(container).toBe('admin_audit_logs');
    expect(row).toMatchObject({ action: 'work_bookings_updated', details: { fields: ['mailbox'] } });
    expect(JSON.stringify(row)).not.toContain('example.com');
  });

  it('refuses a save it cannot use', async () => {
    const { h, store } = setUp();
    expect((await h.save(request('{"mailbox":"x"}'), context)).status).toBe(400);
    expect((await h.save(request(JSON.stringify({ names: ['x'.repeat(9000)] })), context)).status).toBe(400);
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('answers a check with two numbers and no meeting', async () => {
    const { h, read } = setUp();
    const res = await h.check({}, context);
    expect(bodyOf(res)).toEqual({ ok: true, days: 60, meetings: 2, booked: 1 });
    expect(read).toHaveBeenCalledWith({ mailbox: MAILBOX, from: FROM, to: new Date('2027-03-02T00:00:00.000Z') });
  });

  it('says why a check stopped', async () => {
    const refused = new BookingsReadError('Not yet.', { code: 'NOT_ALLOWED', upstream: 403 });
    const res = await setUp({ read: vi.fn().mockRejectedValue(refused) }).h.check({}, context);
    expect(res.status).toBe(502);
    expect(bodyOf(res)).toEqual({ ok: false, code: 'NOT_ALLOWED', error: 'Not yet.' });
    expect((await setUp({ store: storeWith(null) }).h.check({}, context)).status).toBe(400);
  });

  it('keeps an unexpected failure to itself, and refuses anyone else', async () => {
    const res = await setUp({ read: vi.fn().mockRejectedValue(new Error('PRIVATE-WORDS')) }).h.check({}, context);
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('PRIVATE-WORDS');
    guard.requireRole.mockResolvedValueOnce({ error: { status: 403, headers: {}, body: '{}' } });
    const refused = await setUp().h.read({}, context);
    expect(refused).toMatchObject({ status: 403, headers: { 'Cache-Control': 'private, no-store' } });
  });
});
