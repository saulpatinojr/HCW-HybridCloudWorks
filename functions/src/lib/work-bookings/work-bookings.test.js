/** The business account and the meetings booked in Microsoft Bookings: the sign-in, the read, the Calendar source and the routes. Every person is made up. */
import { describe, expect, it, vi } from 'vitest';
import { CALENDAR_KINDS, COLLECTORS, collectorsFor } from '../calendar.js';
import { SOURCES as OUTLOOK_SOURCES } from '../outlook-calendar/blocks.js';
import { collectBookings, isBooking } from './collector.js';
import { RENEW_EVERY_MS, keepSignedIn, meetingsOf } from './connection.js';
import { createWorkBookingsHandlers } from './handlers.js';
import { BookingsReadError, PENDING_TTL_MS, readMeetings } from './microsoft.js';
import { REDIRECT_URI } from './return-address.js';
import { FIRST_NAMES, parseSettings, saveSettings } from './settings.js';

const MAILBOX = 'owner@example.com';
const APP_ID = '00000000-0000-0000-0000-000000000001';
const FROM = new Date('2027-01-01T00:00:00.000Z');
const later = (ms) => new Date(FROM.getTime() + ms).toISOString();
const HOUR = 60 * 60_000;
const SET = {
  id: 'work_bookings',
  enabled: true,
  mailbox: MAILBOX,
  names: [...FIRST_NAMES],
  clientId: APP_ID,
  status: 'connected',
  account: MAILBOX,
  connectedAt: later(-HOUR),
  renewedAt: later(-HOUR),
  accessToken: 'ACCESS-old',
  accessExpiresAt: later(HOUR),
  refreshToken: 'REFRESH-old',
  _etag: '"1"',
};
const SIGN_IN_FIELDS = ['refreshToken', 'accessToken', 'accessExpiresAt', 'renewedAt', 'pending'];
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

/** A store that keeps what is written; `doc()` is what it holds now. */
const storeWith = (first = SET) => {
  let held = first;
  const put = async (_container, next) => (held = { ...next, _etag: '"n"' });
  return { doc: () => held, readDoc: vi.fn(async () => held), createDoc: vi.fn(put), replaceDocIfMatch: vi.fn(put), upsertDoc: vi.fn(async (_c, next) => next) };
};
const answerWith = (status, body) => ({ ok: status < 300, status, json: async () => body });
const idToken = (claims) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
const TOKENS = { access_token: 'ACCESS-new', refresh_token: 'REFRESH-new', expires_in: 3600, id_token: idToken({ email: MAILBOX }) };
/** Microsoft's sign-in answers `signIn`; its calendar answers `calendar`. */
const microsoft = ({ signIn = answerWith(200, TOKENS), calendar = answerWith(200, { value: [] }) } = {}) =>
  vi.fn(async (address) => (address.startsWith('https://login.microsoftonline.com/') ? signIn : calendar));
const fieldsOf = (fetch, call = 0) => Object.fromEntries(new URLSearchParams(fetch.mock.calls[call][1].body));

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
    const store = storeWith();
    const items = await collectBookings({ store, from: FROM, to: TO, read });
    expect(read).toHaveBeenCalledWith({ store, settings: expect.objectContaining(SET), from: FROM, to: TO });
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

  it('does not take either of the owner’s own addresses for a guest', async () => {
    const attendees = [{ emailAddress: { address: 'me@example.net' } }, { emailAddress: { address: 'guest@example.org' } }];
    const [one] = await collectBookings({ store: storeWith({ ...SET, account: 'Me@Example.net' }), from: FROM, to: TO, read: async () => [meeting({ attendees })] });
    expect(one.meta.guest).toBe('guest@example.org');
  });

  it('fails out loud when Microsoft has ended the sign-in, so the Calendar says that something is missing', async () => {
    const store = storeWith({ ...SET, status: 'signed-out' });
    await expect(collectBookings({ store, from: FROM, to: TO })).rejects.toMatchObject({ code: 'SIGNED_OUT' });
  });

  it.each([
    ['nothing is saved', null],
    ['it is switched off', { ...SET, enabled: false }],
    ['no account is connected', { ...SET, status: 'off' }],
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
  const ask = (fetch) => readMeetings({ token: 'made-up-token', from: FROM, to: TO, fetch });

  it('asks for the signed-in calendar and only the fields it uses, and reads every page', async () => {
    const more = 'https://graph.microsoft.com/v1.0/next';
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(answerWith(200, { value: [meeting()], '@odata.nextLink': more }))
      .mockResolvedValueOnce(answerWith(200, { value: [PRIVATE] }));
    expect(await ask(fetch)).toHaveLength(2);
    const address = new URL(fetch.mock.calls[0][0]);
    expect(address.origin + address.pathname).toBe('https://graph.microsoft.com/v1.0/me/calendarView');
    expect(address.searchParams.get('$select')).toBe('id,subject,start,end,isAllDay,isCancelled,attendees,webLink');
    expect(address.searchParams.get('startDateTime')).toBe(FROM.toISOString());
    expect(fetch.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer made-up-token', Prefer: 'outlook.timezone="UTC"' });
    expect(fetch.mock.calls[1][0]).toBe(more);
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
    ['UNREACHABLE', vi.fn().mockRejectedValue(new Error('socket for owner@example.com'))],
    ['MICROSOFT_FAILED', vi.fn().mockResolvedValue(answerWith(200, {}))],
  ])('answers %s when there is no usable answer', async (code, fetch) => {
    await expect(ask(fetch)).rejects.toMatchObject({ code });
  });
});

describe('staying signed in', () => {
  const now = () => FROM;
  const read = (store, fetch) => meetingsOf({ store, settings: store.doc(), from: FROM, to: TO, fetch, now });

  it('uses the token it has while it is good', async () => {
    const fetch = microsoft();
    const store = storeWith();
    await read(store, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer ACCESS-old');
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('renews an old one at the directory that owns the address, and keeps the new pair', async () => {
    const fetch = microsoft();
    const store = storeWith({ ...SET, accessExpiresAt: later(60_000) });
    await read(store, fetch);
    expect(fetch.mock.calls[0][0]).toBe('https://login.microsoftonline.com/example.com/oauth2/v2.0/token');
    expect(fieldsOf(fetch)).toEqual({
      client_id: APP_ID,
      grant_type: 'refresh_token',
      refresh_token: 'REFRESH-old',
      scope: 'openid profile email offline_access https://graph.microsoft.com/Calendars.ReadBasic',
    });
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer ACCESS-new');
    expect(store.doc()).toMatchObject({ accessToken: 'ACCESS-new', refreshToken: 'REFRESH-new', renewedAt: FROM.toISOString() });
  });

  it('tries once more with a new token when Microsoft ended the old one early', async () => {
    const fetch = microsoft();
    fetch.mockResolvedValueOnce(answerWith(401, {}));
    await read(storeWith(), fetch);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not bring a sign-in back after a Disconnect', async () => {
    const store = storeWith({ ...SET, accessExpiresAt: later(0) });
    const settings = store.doc();
    await store.createDoc('admin_config', { ...SET, status: 'off', connectedAt: undefined, refreshToken: undefined });
    await meetingsOf({ store, settings, from: FROM, to: TO, fetch: microsoft(), now });
    expect(store.doc()).toMatchObject({ status: 'off', refreshToken: undefined });
  });

  it('writes down a sign-in that ended, and forgets its tokens', async () => {
    const store = storeWith({ ...SET, accessExpiresAt: later(0) });
    await expect(read(store, microsoft({ signIn: answerWith(400, { error: 'invalid_grant' }) }))).rejects.toMatchObject({ code: 'SIGNED_OUT', status: 409 });
    expect(store.doc().status).toBe('signed-out');
    for (const field of SIGN_IN_FIELDS) expect(store.doc()).not.toHaveProperty(field);
  });

  it('keeps the sign-in through an outage, and refuses to read without one', async () => {
    const store = storeWith({ ...SET, accessExpiresAt: later(0) });
    await expect(read(store, microsoft({ signIn: answerWith(503, null) }))).rejects.toMatchObject({ code: 'MICROSOFT_FAILED' });
    expect(store.doc()).toMatchObject({ status: 'connected', refreshToken: 'REFRESH-old' });
    await expect(read(storeWith({ ...SET, status: 'off' }), vi.fn())).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
  });

  describe('on the 15-minute tick', () => {
    const tick = (store, fetch, notify = vi.fn()) => keepSignedIn({ store, fetch, now, notify, log: { warn: vi.fn() } }).then(() => notify);

    it('renews once a day, and asks nothing in between or while nothing is connected', async () => {
      const fetch = microsoft();
      await tick(storeWith(), fetch);
      await tick(storeWith(null), fetch);
      expect(fetch).not.toHaveBeenCalled();
      const store = storeWith({ ...SET, renewedAt: later(-RENEW_EVERY_MS) });
      expect(await tick(store, fetch)).not.toHaveBeenCalled();
      expect(store.doc().refreshToken).toBe('REFRESH-new');
    });

    it('says once that it is signed out', async () => {
      const store = storeWith({ ...SET, renewedAt: undefined });
      const fetch = microsoft({ signIn: answerWith(400, { error: 'invalid_grant' }) });
      const notify = await tick(store, fetch);
      await tick(store, fetch, notify);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify.mock.calls[0][0]).toMatchObject({ source: 'work_bookings', title: 'Your business account is signed out' });
    });

    it('never throws', async () => {
      const store = { ...storeWith(), readDoc: vi.fn().mockRejectedValue(new Error('database away')) };
      await expect(tick(store, microsoft())).resolves.not.toHaveBeenCalled();
      await expect(tick(storeWith({ ...SET, renewedAt: undefined }), vi.fn().mockRejectedValue(new Error('no network')))).resolves.not.toHaveBeenCalled();
    });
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
    [{ mailbox: 'a@common' }],
    [{ clientId: 'not-an-id' }],
    [{ refreshToken: 'x' }],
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

  it('cannot be on without an account and a name', async () => {
    await expect(saveSettings(storeWith(null), { enabled: true })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(saveSettings(storeWith(), { names: [] })).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('keeps the address and the app of a connected account, and lets the same ones through', async () => {
    await expect(saveSettings(storeWith(), { mailbox: 'other@example.com' })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(saveSettings(storeWith(), { clientId: '' })).rejects.toMatchObject({ code: 'INVALID' });
    expect(await saveSettings(storeWith(), { mailbox: MAILBOX, names: ['Review'] })).toMatchObject({ names: ['Review'], status: 'connected' });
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
  const OFF = { id: 'work_bookings', mailbox: MAILBOX, clientId: APP_ID, status: 'off', enabled: false, names: [...FIRST_NAMES], _etag: '"1"' };
  const setUp = ({ store = storeWith(), fetch = microsoft({ calendar: answerWith(200, { value: [meeting(), PRIVATE] }) }), at = FROM } = {}) => {
    const clock = { at };
    return { store, fetch, clock, h: createWorkBookingsHandlers({ guard, store, fetch, now: () => clock.at, uuid: () => 'fixed' }) };
  };
  const request = (body, params) => ({ method: 'POST', params, headers: new Headers(), body: new Response(JSON.stringify(body)).body });
  const act = (h, action, body = {}) => h.act(request(body, { action }), context);
  const bodyOf = (res) => JSON.parse(res.body);
  const auditRows = (store) => store.upsertDoc.mock.calls.map(([, row]) => row);

  it('reads the settings and how the sign-in stands, and no token', async () => {
    const res = await setUp().h.read({}, context);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(bodyOf(res)).toEqual({
      ok: true,
      bookings: { enabled: true, mailbox: MAILBOX, names: [...FIRST_NAMES], clientId: APP_ID, status: 'connected', account: MAILBOX, connectedAt: SET.connectedAt },
    });
  });

  it('saves, and the audit row names the settings and no address', async () => {
    const { h, store } = setUp({ store: storeWith(OFF) });
    const res = await h.save(request({ mailbox: 'other@example.com' }), context);
    expect(res.status).toBe(200);
    expect(bodyOf(res).bookings.mailbox).toBe('other@example.com');
    const [container, row] = store.upsertDoc.mock.calls[0];
    expect(container).toBe('admin_audit_logs');
    expect(row).toMatchObject({ action: 'work_bookings_updated', details: { fields: ['mailbox'] } });
    expect(JSON.stringify(row)).not.toContain('example.com');
  });

  it('refuses a save it cannot use', async () => {
    const { h, store } = setUp();
    expect((await h.save(request({ mailbox: 'x' }), context)).status).toBe(400);
    expect((await h.save(request({ names: ['x'.repeat(9000)] }), context)).status).toBe(400);
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  describe('connecting', () => {
    /** Press Connect, and take the state out of the address like Microsoft does. */
    const start = async (over) => {
      const parts = setUp({ store: storeWith(OFF), ...over });
      const res = await act(parts.h, 'connect');
      const address = new URL(bodyOf(res).address);
      return { ...parts, res, address, back: { state: address.searchParams.get('state'), code: 'the-code' } };
    };

    it('sends the owner to the directory that owns the address, and keeps no state or token in the open', async () => {
      const { res, address, store, back } = await start();
      expect(address.origin + address.pathname).toBe('https://login.microsoftonline.com/example.com/oauth2/v2.0/authorize');
      expect(Object.fromEntries(address.searchParams)).toMatchObject({
        client_id: APP_ID,
        response_type: 'code',
        redirect_uri: 'https://hybridcloudworks.com/admin/calendar/oauth/callback',
        code_challenge_method: 'S256',
        scope: 'openid profile email offline_access https://graph.microsoft.com/Calendars.ReadBasic',
        login_hint: MAILBOX,
      });
      const { pending } = store.doc();
      expect(res.body).not.toContain(pending.codeVerifier);
      expect(JSON.stringify(pending)).not.toContain(back.state);
    });

    it('exchanges the code, keeps the sign-in and switches the bookings on', async () => {
      const { h, store, fetch, back } = await start();
      const { codeVerifier } = store.doc().pending;
      const res = await act(h, 'finish', back);
      expect(bodyOf(res).bookings).toMatchObject({ status: 'connected', enabled: true, account: MAILBOX });
      expect(res.body).not.toMatch(/ACCESS|REFRESH/);
      expect(fieldsOf(fetch)).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', code_verifier: codeVerifier, redirect_uri: REDIRECT_URI, client_id: APP_ID });
      expect(fieldsOf(fetch)).not.toHaveProperty('client_secret');
      expect(store.doc()).toMatchObject({ refreshToken: 'REFRESH-new', renewedAt: FROM.toISOString() });
      expect(store.doc()).not.toHaveProperty('pending');
      expect(auditRows(store).map(({ action }) => action)).toEqual(['work_bookings_connect_started', 'work_bookings_connected']);
      expect(JSON.stringify(auditRows(store))).not.toMatch(/ACCESS|REFRESH|example\.com|the-code/);
    });

    it('takes a sign-in once', async () => {
      const { h, fetch, back } = await start();
      await act(h, 'finish', back);
      const again = await act(h, 'finish', back);
      expect(again.status).toBe(400);
      expect(bodyOf(again).error).toMatch(/already used/);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['another state', { state: 'made-up', code: 'c' }],
      ['no code', { state: 's' }],
      ['no body', null],
    ])('refuses %s without asking Microsoft', async (_case, body) => {
      const { h, fetch, store } = await start();
      expect((await act(h, 'finish', body)).status).toBe(400);
      expect(fetch).not.toHaveBeenCalled();
      expect(store.doc().pending).toBeTruthy();
    });

    it('refuses one that took too long, or that somebody else started', async () => {
      const slow = await start();
      slow.clock.at = new Date(FROM.getTime() + PENDING_TTL_MS);
      expect((await act(slow.h, 'finish', slow.back)).status).toBe(400);
      const other = await start();
      guard.requireRole.mockResolvedValueOnce({ user: { oid: 'owner-2' }, role: 'super_admin' });
      expect((await act(other.h, 'finish', other.back)).status).toBe(400);
      expect(other.fetch).not.toHaveBeenCalled();
    });

    it('does not connect an address that changed while Microsoft was asked', async () => {
      const { store, back } = await start();
      const fetch = vi.fn(async () => {
        await store.replaceDocIfMatch('admin_config', { ...store.doc(), mailbox: 'other@example.com' });
        return answerWith(200, TOKENS);
      });
      const late = createWorkBookingsHandlers({ guard, store, fetch, now: () => FROM, uuid: () => 'fixed' });
      expect((await act(late, 'finish', back)).status).toBe(409);
      expect(store.doc()).toMatchObject({ status: 'off', mailbox: 'other@example.com' });
    });

    it.each([
      [answerWith(401, { error: 'invalid_client', error_codes: [7000218], error_description: 'PRIVATE-WORDS' }), 400, 'APP_REFUSED', /Mobile and desktop/],
      [answerWith(400, { error: 'invalid_grant', error_codes: [70008], error_description: 'PRIVATE-WORDS' }), 400, 'SIGN_IN_REFUSED', /\(AADSTS70008\)/],
      [answerWith(400, { error: 'odd' }), 400, 'SIGN_IN_REFUSED', /refused the sign-in\. Press/],
      [answerWith(200, { access_token: 'ACCESS-only' }), 400, 'SIGN_IN_REFUSED', /Press Connect/],
      [answerWith(503, null), 502, 'MICROSOFT_FAILED', /HTTP 503/],
    ])('says why Microsoft refused, in its own words (%#)', async (signIn, status, code, words) => {
      const { h, store, back } = await start({ fetch: microsoft({ signIn }) });
      const res = await act(h, 'finish', back);
      expect(res.status).toBe(status);
      expect(bodyOf(res)).toMatchObject({ code, error: expect.stringMatching(words) });
      expect(res.body).not.toContain('PRIVATE-WORDS');
      expect(store.doc().status).toBe('off');
    });

    it('needs the address and the application id first', async () => {
      const { h } = setUp({ store: storeWith(null) });
      expect((await act(h, 'connect')).status).toBe(400);
    });

    it('forgets the sign-in on Disconnect, and keeps the settings', async () => {
      const { h, store } = setUp();
      expect(bodyOf(await act(h, 'disconnect')).bookings).toMatchObject({ status: 'off', enabled: false, account: '', mailbox: MAILBOX, clientId: APP_ID });
      for (const field of [...SIGN_IN_FIELDS, 'connectedAt']) expect(store.doc()).not.toHaveProperty(field);
    });
  });

  it('answers a check with two numbers and no meeting', async () => {
    const { h, fetch } = setUp();
    const res = await act(h, 'check');
    expect(bodyOf(res)).toEqual({ ok: true, days: 60, meetings: 2, booked: 1 });
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('endDateTime')).toBe('2027-03-02T00:00:00.000Z');
  });

  it('says why a check stopped', async () => {
    const res = await act(setUp({ fetch: microsoft({ calendar: answerWith(403, {}) }) }).h, 'check');
    expect(res.status).toBe(502);
    expect(bodyOf(res)).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    expect((await act(setUp({ store: storeWith(null) }).h, 'check')).status).toBe(409);
    expect((await act(setUp({ store: storeWith({ ...SET, names: [] }) }).h, 'check')).status).toBe(400);
  });

  it('knows no other step, keeps an unexpected failure to itself, and refuses anyone else', async () => {
    expect((await act(setUp().h, 'constructor')).status).toBe(404);
    const store = { ...storeWith(), readDoc: vi.fn().mockRejectedValue(new Error('PRIVATE-WORDS')) };
    const res = await act(setUp({ store }).h, 'check');
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('PRIVATE-WORDS');
    guard.requireRole.mockResolvedValueOnce({ error: { status: 403, headers: {}, body: '{}' } });
    expect(await setUp().h.read({}, context)).toMatchObject({ status: 403, headers: { 'Cache-Control': 'private, no-store' } });
  });
});
