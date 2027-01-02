/**
 * The Outlook connection. What must hold: only short blocks leave the site,
 * in the words the owner approved; only events carrying this site's mark are
 * ever changed or removed; nothing is removed on a guess; the tokens are in
 * no answer, log or audit row and go to Microsoft alone; the invitation is
 * off until it is switched on; what is over stays, and is there once, in
 * whatever time zone it was held; and a sign-in that ended is said once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { collectSpeakingEvents } from '../calendar/collectors.js';
import { collectCertPlans } from '../cert-plans/collector.js';
import { blockOf, blocksOf } from './blocks.js';
import { createOutlookCalendarHandlers } from './handlers.js';
import { MARK } from './microsoft.js';
import { AHEAD_DAYS, eventOf, planChanges, syncOutlook } from './sync.js';

const NOW = new Date('2027-02-09T15:00:00.000Z');
const APP = '00000000-0000-0000-0000-000000000001';
const WORK = 'owner@work.example';
const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SECRETS = ['refresh-1', 'refresh-2', 'access-1', 'access-2', 'device-1'];

const item = (over) => ({ start: '2027-02-11T00:00:00.000Z', end: null, allDay: true, status: '', meta: {}, ...over });
const talk = (talkStatus, over) =>
  item({ id: 'speaking:t1', kind: 'speaking', title: 'Example Summit', meta: { talkStatus, location: 'Denver', topic: 'Costs' }, ...over });
const exam = item({
  id: 'exam:e1',
  kind: 'exam',
  title: 'Example exam',
  allDay: false,
  start: '2027-02-11T15:00:00.000Z',
  end: '2027-02-11T17:00:00.000Z',
  meta: { location: 'Online' },
});

describe('what leaves the site', () => {
  const words = (one) => {
    const block = blockOf(one);
    return block && [block.subject, block.showAs];
  };

  it.each([
    [talk('accepted'), ['Speaking: Example Summit', 'busy']],
    [talk('proposed'), ['Hold: speaking', 'tentative']],
    [talk('idea'), null],
    [talk(null), null],
    [talk('declined'), null],
    [item({ kind: 'opportunity', title: 'Example Days', meta: { talkStatus: 'proposed' } }), ['Hold: speaking', 'tentative']],
    [exam, ['Exam: Example exam', 'busy']],
    [item({ kind: 'voucher', title: 'Example voucher runs out' }), ['Reminder: Example voucher runs out', 'free']],
    [item({ kind: 'certification', title: 'Expires: Example Architect' }), ['Reminder: Example Architect runs out', 'free']],
    [item({ kind: 'certification', title: 'Renew: Example Architect' }), ['Reminder: renew Example Architect', 'free']],
    [item({ kind: 'cert-retirement', title: 'Example Expert (EX-100) is retiring' }), ['Reminder: Example Expert (EX-100) is retiring', 'free']],
    [item({ kind: 'cfp-deadline', title: 'CFP deadline: Example Days' }), ['Reminder: Example Days, call for speakers closes', 'free']],
    [item({ kind: 'attend', title: 'Example Week', status: 'attending', meta: { part: 'event' } }), ['Attending: Example Week', 'busy']],
    [item({ kind: 'attend', title: 'Example Week', status: 'interested', meta: { part: 'event' } }), null],
    [item({ kind: 'attend', title: 'Flight: out (Example Week)', status: 'attending', meta: { part: 'trip' } }), null],
    [item({ kind: 'attend-deadline', title: 'Card is charged: Example Week' }), null],
    [item({ kind: 'content', title: 'An article' }), null],
    [item({ kind: 'alert', title: 'Private' }), null],
  ])('%j', (one, expected) => {
    expect(words(one)).toEqual(expected);
  });

  it('is a title, the time and nothing else', () => {
    const [block] = blocksOf([talk('accepted')]).values();
    expect(Object.keys(block).sort()).toEqual(['allDay', 'end', 'group', 'id', 'showAs', 'start', 'subject']);
    expect(JSON.stringify(eventOf(block, null))).not.toMatch(/Denver|Costs/);
  });

  it('holds every day of an event, and an hour for a talk with no end', () => {
    expect(blockOf(talk('accepted', { end: '2027-02-13T00:00:00.000Z' }))).toMatchObject({ allDay: true, start: '2027-02-11', end: '2027-02-14' });
    expect(blockOf(talk('accepted', { allDay: false, start: '2027-02-11T15:00:00.000Z' }))).toMatchObject({ allDay: false, end: '2027-02-11T16:00:00.000Z' });
    const [timed] = blocksOf([exam]).values();
    expect(eventOf(timed, null)).toMatchObject({ start: { dateTime: '2027-02-11T15:00:00.000', timeZone: 'UTC' }, isReminderOn: false, attendees: [] });
  });

  it('leaves out what the owner switched off', () => {
    expect([...blocksOf([talk('accepted'), exam], { talks: false }).keys()]).toEqual(['exam:e1']);
  });
});

describe('the invitation to work', () => {
  const people = (one, invite) => eventOf([...blocksOf([one]).values()][0], invite).attendees;

  it('is sent to nobody until it is on, and then only for talks and exams', () => {
    expect(people(exam, { enabled: false, address: WORK })).toEqual([]);
    expect(people(exam, { enabled: true, address: '' })).toEqual([]);
    const on = { enabled: true, address: WORK };
    expect(people(exam, on)).toEqual([{ type: 'required', emailAddress: { address: WORK } }]);
    expect(people(talk('accepted'), on)).toHaveLength(1);
    expect(people(talk('proposed'), on)).toEqual([]);
    expect(people(item({ id: 'v', kind: 'voucher', title: 'V' }), on)).toEqual([]);
  });
});

describe('planChanges', () => {
  const wanted = new Map([...blocksOf([talk('accepted'), exam])].map(([id, block]) => [id, eventOf(block, null)]));
  const asFound = (id, event, over) => ({ id, ...event, mark: event.singleValueExtendedProperties[0].value, ...over });
  const all = [...wanted.values()];

  it('does nothing when everything is as it was sent', () => {
    expect(planChanges(wanted, all.map((event, i) => asFound(`o${i}`, event)), true)).toEqual({ create: [], update: [], remove: [] });
  });

  it('puts back what was renamed or deleted, removes what is over and what is there twice, and leaves the owner’s own', () => {
    const plan = planChanges(
      wanted,
      [
        asFound('renamed', all[0], { subject: 'Mine now' }),
        asFound('twice', all[0]),
        { id: 'over', mark: 'abc speaking:gone', subject: 'Speaking: Gone' },
        { id: 'own', mark: null, subject: 'Lunch' },
      ],
      true
    );
    expect(plan).toEqual({ create: [all[1]], update: [['renamed', all[0]]], remove: ['twice', 'over'] });
  });

  it('removes no event without an end, neither one that looks over nor a second one', () => {
    const open = [asFound('first', all[0], { end: null }), asFound('second', all[0], { end: null }), { id: 'over', mark: 'abc speaking:gone', end: null }];
    expect(planChanges(wanted, open, true)).toEqual({ create: [all[1]], update: [], remove: [] });
  });

  it('removes nothing that only looks gone when a source could not be read', () => {
    expect(planChanges(new Map(), [{ id: 'x', mark: 'abc speaking:t1' }], false).remove).toEqual([]);
  });
});

/** Microsoft, as far as this feature knows it: one account, its calendars and their events. */
function microsoft() {
  const state = { calendars: new Map(), signIn: 'pending', dead: false, calls: [], made: 0, refuse: null, answer: (event) => event };
  const json = (status, body = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  const idToken = `x.${Buffer.from(JSON.stringify({ email: 'owner@outlook.example' })).toString('base64url')}.x`;
  const token = (form) => {
    if (form.get('grant_type') === 'refresh_token') {
      return state.dead ? json(400, { error: 'invalid_grant' }) : json(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 });
    }
    if (state.signIn !== 'done') return json(400, { error: state.signIn === 'pending' ? 'authorization_pending' : 'authorization_declined' });
    return json(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, id_token: idToken });
  };
  const graph = (method, url, body) => {
    const [, , , calendarId, , eventId] = url.pathname.replace('/v1.0', '').split('/').map(decodeURIComponent);
    if (state.refuse?.(method, url)) return json(500);
    if (!calendarId) {
      const id = `cal-${(state.made += 1)}`;
      state.calendars.set(id, new Map());
      return json(201, { id });
    }
    const events = state.calendars.get(calendarId);
    if (!events) return json(404);
    if (method === 'GET' && !url.pathname.includes('/events')) return json(200, { id: calendarId });
    if (method === 'GET') {
      // As Outlook does: the events that start at or after the time asked for, by its own UTC clock.
      const since = /ge '([^']+)'/.exec(url.searchParams.get('$filter'))?.[1] ?? '';
      const listed = [...events].map(([id, event]) => [id, state.answer(event)]).filter(([, { start }]) => !start || start.dateTime >= since);
      return json(200, { value: listed.map(([id, event]) => ({ id, ...event })) });
    }
    if (method === 'POST') events.set(`ev-${(state.made += 1)}`, body);
    if (method === 'PATCH') events.set(eventId, { ...events.get(eventId), ...body });
    if (method === 'DELETE' && eventId) events.delete(eventId);
    if (method === 'DELETE' && !eventId) state.calendars.delete(calendarId);
    return method === 'DELETE' ? json(204) : json(200);
  };
  state.fetch = vi.fn(async (address, options) => {
    const url = new URL(address);
    state.calls.push({ method: options.method, address, options });
    if (address === `${LOGIN}devicecode`) {
      return json(200, { device_code: 'device-1', user_code: 'ABCD-EFGH', verification_uri: 'https://www.microsoft.com/link', expires_in: 900 });
    }
    if (address === `${LOGIN}token`) return token(new URLSearchParams(options.body));
    if (address.startsWith(`${GRAPH}/`)) return graph(options.method, url, options.body && JSON.parse(options.body));
    throw new Error(`no such address: ${address}`);
  });
  state.subjects = () => [...state.calendars.values()].flatMap((events) => [...events.values()].map(({ subject }) => subject)).sort();
  return state;
}

let store;
let outlook;
let items;
let handlers;
let context;
let clock;
let notify;
const collectors = {
  speaking: async () => items,
  opportunity: async () => [],
  certification: async () => [],
  'cert-retirement': async () => [],
  exam: async () => [],
  'cert-tracker': async () => [],
  attend: async () => [],
};
const deps = () => ({ store, fetch: outlook.fetch, now: () => clock, collectors, notify, log: context });
const request = (params, body) => {
  const text = JSON.stringify(body ?? {});
  return { params, headers: new Headers({ 'content-length': String(text.length) }), text: async () => text, body: new Response(text).body };
};
const answer = async (promise) => {
  const res = await promise;
  return { status: res.status, ...JSON.parse(res.body) };
};
const save = (body) => answer(handlers.save(request({}, body), context));
const act = (action) => answer(handlers.act(request({ action }), context));
const stored = () => store.get('admin_config', 'outlook_calendar');

beforeEach(() => {
  store = memoryStore();
  outlook = microsoft();
  items = [talk('accepted'), exam];
  clock = NOW;
  notify = vi.fn();
  context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  handlers = createOutlookCalendarHandlers({ guard: { requireRole: async () => ({ user: { oid: 'owner' } }) }, ...deps() });
});

async function connected() {
  await save({ clientId: APP });
  await act('connect');
  outlook.signIn = 'done';
  return act('collect');
}

describe('the owner’s role', () => {
  it('is asked for by every route, and a refusal runs nothing', async () => {
    const requireRole = vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{}' } }));
    const closed = createOutlookCalendarHandlers({ guard: { requireRole }, store: {}, fetch: outlook.fetch });
    for (const run of Object.values(closed)) expect((await run(request({ action: 'sync' }), context)).status).toBe(403);
    expect(requireRole.mock.calls.map(([, role]) => role)).toEqual(['super_admin', 'super_admin', 'super_admin']);
    expect(outlook.fetch).not.toHaveBeenCalled();
  });
});

describe('connecting', () => {
  it('shows a code, waits, then sends the blocks to a calendar of its own', async () => {
    expect((await act('connect')).error).toMatch(/application id first/);
    await save({ clientId: APP.toUpperCase() });
    const started = await act('connect');
    expect(started.connection.waiting).toMatchObject({ code: 'ABCD-EFGH', address: 'https://www.microsoft.com/link' });
    expect((await act('collect')).state).toBe('waiting');
    outlook.signIn = 'done';
    const done = await act('collect');
    expect(done).toMatchObject({ state: 'connected', connection: { status: 'connected', account: 'owner@outlook.example', waiting: null, last: { count: 2, error: null } } });
    expect(outlook.subjects()).toEqual(['Exam: Example exam', 'Speaking: Example Summit']);
    expect(outlook.calls.find(({ address }) => address === `${GRAPH}/me/calendars`).options.body).toBe('{"name":"HCW"}');
  });

  it('ends when the owner turns it down or lets it run out', async () => {
    await save({ clientId: APP });
    await act('connect');
    outlook.signIn = 'declined';
    expect(await act('collect')).toMatchObject({ state: 'ended', connection: { status: 'off', waiting: null } });
    await act('connect');
    outlook.signIn = 'pending';
    clock = new Date(NOW.getTime() + 16 * 60_000);
    expect((await act('collect')).state).toBe('ended');
  });

  it('keeps every token out of answers, logs and audit rows, and sends them to Microsoft alone', async () => {
    const answers = [await connected(), await act('sync'), await answer(handlers.read(request({}), context))];
    const seen = JSON.stringify([answers, store.audit, context.log.mock.calls, context.warn.mock.calls, context.error.mock.calls]);
    for (const secret of SECRETS) expect(seen).not.toContain(secret);
    expect(store.audit.map(({ action }) => action)).toEqual(['outlook_calendar_updated', 'outlook_calendar_connect_started', 'outlook_calendar_connected']);
    for (const { address, options } of outlook.calls) {
      expect(address.startsWith(LOGIN) || address.startsWith(`${GRAPH}/`)).toBe(true);
      expect(options.redirect).toBe('error');
    }
  });
});

describe('a check', () => {
  it('changes only what changed, and leaves the owner’s own events alone', async () => {
    await connected();
    const [events] = outlook.calendars.values();
    events.set('own', { subject: 'Lunch' });
    outlook.calls.length = 0;
    expect(await syncOutlook(deps())).toMatchObject({ ran: true, changed: 0 });
    items = [talk('accepted', { title: 'Renamed Summit' })];
    expect(await syncOutlook(deps())).toMatchObject({ changed: 2, count: 1 });
    expect(outlook.subjects()).toEqual(['Lunch', 'Speaking: Renamed Summit']);
    const listed = new URL(outlook.calls.find(({ address }) => address.includes('/events?')).address);
    // Asked for whole: what began long ago can still be on.
    expect(listed.searchParams.get('$filter')).toBeNull();
    expect(listed.searchParams.get('$expand')).toContain(MARK);
    expect(AHEAD_DAYS).toBeGreaterThan(365);
  });

  it('makes the calendar again when the owner deleted it', async () => {
    await connected();
    outlook.calendars.clear();
    await syncOutlook(deps());
    expect(outlook.subjects()).toHaveLength(2);
  });

  it('removes nothing when a source cannot be read', async () => {
    await connected();
    const broken = { ...collectors, speaking: async () => { throw new Error('down'); } };
    expect(await syncOutlook({ ...deps(), collectors: broken })).toMatchObject({ ran: true, changed: 0 });
    expect(outlook.subjects()).toHaveLength(2);
  });

  it('renews the sign-in before it runs out, and keeps the new one', async () => {
    await connected();
    clock = new Date(NOW.getTime() + 2 * 60 * 60_000);
    await syncOutlook(deps());
    expect(stored()).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });

  it('says once that the sign-in ended, forgets it, and then stays quiet', async () => {
    await connected();
    outlook.dead = true;
    clock = new Date(NOW.getTime() + 2 * 60 * 60_000);
    expect(await syncOutlook(deps())).toMatchObject({ signedOut: true });
    expect(await syncOutlook(deps())).toEqual({ ran: false });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(stored()).toMatchObject({ status: 'signed-out', last: { count: 2, error: expect.stringMatching(/signed out/) } });
    expect(stored()).not.toHaveProperty('refreshToken');
  });

  it('keeps going after Outlook refuses one change, and never runs twice at once', async () => {
    await connected();
    items = [...items, talk('accepted', { id: 'speaking:t2', title: 'Second' })];
    outlook.refuse = (method) => method === 'POST';
    expect(await syncOutlook(deps())).toMatchObject({ ran: true, error: expect.stringMatching(/HTTP 500/) });
    expect(stored()).toMatchObject({ status: 'connected' });
    outlook.refuse = null;
    const both = await Promise.all([syncOutlook(deps()), syncOutlook(deps())]);
    expect(both.filter(({ ran }) => ran)).toHaveLength(1);
    expect(outlook.subjects()).toHaveLength(3);
  });

  it('does nothing at all while Outlook is not connected', async () => {
    expect(await syncOutlook(deps())).toEqual({ ran: false });
    expect(outlook.fetch).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });
});

describe('what is over', () => {
  const HOUR_MS = 60 * 60_000;
  const row = (over) => ({ id: 't1', eventName: 'Example Summit', status: 'accepted', timeZone: 'America/Chicago', ...over });
  /** The Speaking page's own source, over made-up talks. */
  const speaking = (rows) => ({ ...collectors, speaking: ({ from, to }) => collectSpeakingEvents({ store: { queryDocs: async () => rows }, from, to }) });
  const changes = (method) => outlook.calls.filter(({ method: used, address }) => used === method && address.includes('/events')).length;

  /** A check every three hours, from the day before `day` until four days after `until`. */
  async function checksAround(day, until, sources) {
    items = [];
    clock = new Date(Date.parse(`${day}T00:00:00Z`) - 24 * HOUR_MS);
    await connected();
    await save({ invite: { enabled: true, address: WORK } });
    const end = Date.parse(`${until}T00:00:00Z`) + 96 * HOUR_MS;
    for (; clock.getTime() < end; clock = new Date(clock.getTime() + 3 * HOUR_MS)) {
      expect(await syncOutlook({ ...deps(), collectors: sources })).toMatchObject({ ran: true, error: null });
    }
  }

  it.each([
    ['an evening in winter', { date: '2027-02-10', startTime: '19:00', endTime: '20:00' }],
    ['an evening in summer', { date: '2027-07-14', startTime: '19:30', endTime: '21:00' }],
    ['the evening before the clocks go forward', { date: '2027-03-13', startTime: '18:30', endTime: '20:00' }],
    ['the evening the clocks went forward', { date: '2027-03-14', startTime: '19:00', endTime: '20:00' }],
    ['the evening before the clocks go back', { date: '2027-11-06', startTime: '19:00', endTime: '20:00' }],
    ['the evening the clocks went back', { date: '2027-11-07', startTime: '18:00', endTime: '19:00' }],
    ['New Year’s Eve', { date: '2027-12-31', startTime: '21:00', endTime: '22:00' }],
    ['an afternoon', { date: '2027-02-10', startTime: '14:00', endTime: '15:00' }],
    ['an evening in Honolulu', { date: '2027-02-10', startTime: '20:00', endTime: '21:00', timeZone: 'Pacific/Honolulu' }],
    ['a morning in Sydney', { date: '2027-02-10', startTime: '09:00', endTime: '10:00', timeZone: 'Australia/Sydney' }],
    ['a whole day', { date: '2027-02-10' }],
    ['a conference of two days', { date: '2027-02-10', endDate: '2027-02-11' }],
    ['a conference of four days', { date: '2027-02-10', endDate: '2027-02-13' }],
  ])('is sent once and never taken out: %s', async (_when, over) => {
    await checksAround(over.date, over.endDate ?? over.date, speaking([row(over)]));
    // Taking an event out is what makes Outlook tell the work address that it is cancelled.
    expect(changes('DELETE')).toBe(0);
    expect(changes('POST')).toBe(1);
    expect(outlook.subjects()).toEqual(['Speaking: Example Summit']);
  });

  it('stays for an exam in the evening too', async () => {
    const plan = { id: 'cert_exam_00000000-0000-4000-8000-000000000001', docType: 'cert_exam', name: 'Example exam', status: 'booked', date: '2027-02-10', startTime: '19:00', endTime: '21:00', timeZone: 'America/Chicago' };
    const plans = { queryDocs: async (_container, _sql, params = []) => (params.some(({ value }) => value === 'cert_exam') ? [plan] : []) };
    await checksAround(plan.date, plan.date, { ...collectors, exam: ({ from, to }) => collectCertPlans({ store: plans, from, to }) });
    expect([changes('POST'), changes('DELETE'), outlook.subjects()]).toEqual([1, 0, ['Exam: Example exam']]);
  });

  it('still goes when it was called off, up to the day after', async () => {
    const talks = [row({ date: '2027-02-10', startTime: '19:00', endTime: '20:00' }), row({ id: 't2', eventName: 'Second Summit', date: '2027-02-08', endDate: '2027-02-12' })];
    items = [];
    await connected();
    await syncOutlook({ ...deps(), collectors: speaking(talks) });
    expect(outlook.subjects()).toEqual(['Speaking: Example Summit', 'Speaking: Second Summit']);
    clock = new Date('2027-02-11T20:00:00.000Z');
    await syncOutlook({ ...deps(), collectors: speaking([{ ...talks[0], status: 'declined' }, talks[1]]) });
    expect(outlook.subjects()).toEqual(['Speaking: Second Summit']);
  });

  describe('and is changed in Admin while it is on, or just after', () => {
    const conference = (over) => row({ id: 't2', eventName: 'Second Summit', date: '2027-02-08', endDate: '2027-02-14', ...over });
    /** One check at `at`, with what the site says by then. */
    const check = async (at, talks) => {
      clock = new Date(at);
      outlook.calls.length = 0;
      await syncOutlook({ ...deps(), collectors: speaking(talks) });
    };
    const begin = async (talks) => {
      items = [];
      await connected();
      await check('2027-02-08T15:00:00.000Z', talks);
    };

    it('takes out a conference called off on its fifth day, with nothing else on the calendar', async () => {
      await begin([conference()]);
      await check('2027-02-12T15:00:00.000Z', [conference({ status: 'declined' })]);
      expect(outlook.subjects()).toEqual([]);
    });

    it('moves a conference that now starts later, and does not add a second one', async () => {
      await begin([conference()]);
      await check('2027-02-12T15:00:00.000Z', [conference({ date: '2027-02-12' })]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([1, 0, 0]);
      expect(outlook.subjects()).toEqual(['Speaking: Second Summit']);
    });

    it.each([
      ['shortened to a day that is already over', { endDate: '2027-02-09' }],
      ['left with its first day only', { endDate: undefined }],
    ])('keeps a conference that did take place: %s', async (_how, over) => {
      await begin([conference()]);
      await check('2027-02-12T15:00:00.000Z', [conference(over)]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([1, 0, 0]);
      await check('2027-02-12T15:15:00.000Z', [conference(over)]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([0, 0, 0]);
      expect(outlook.subjects()).toEqual(['Speaking: Second Summit']);
    });

    it('reads further back only for what is missing, a month at a time, and never in place of the days ahead', async () => {
      const windows = [];
      const limited = (rows) => ({
        ...collectors,
        speaking: async ({ from, to }) => {
          windows.push([from, to].map((date) => date.toISOString().slice(0, 10)));
          // A source with a limit of one record: older ones come first and hide the rest.
          return (await collectSpeakingEvents({ store: { queryDocs: async () => rows }, from, to })).slice(0, 1);
        },
      });
      const run = async (at, talks) => {
        clock = new Date(at);
        windows.length = 0;
        outlook.calls.length = 0;
        await syncOutlook({ ...deps(), collectors: limited(talks) });
      };
      items = [];
      await connected();
      await run('2027-02-08T15:00:00.000Z', [conference({ endDate: '2027-07-30' })]);
      expect(windows).toHaveLength(1);
      await run('2027-04-20T15:00:00.000Z', [conference({ endDate: '2027-02-09' }), row({ date: '2027-04-22' })]);
      expect(windows.map(([first]) => first)).toEqual(['2027-04-18', '2027-03-18', '2027-02-15', '2027-02-07']);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([1, 1, 0]);
      await run('2027-04-20T15:15:00.000Z', [conference({ endDate: '2027-02-09' }), row({ date: '2027-04-22' })]);
      expect(windows).toHaveLength(1);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([0, 0, 0]);
    });

    it('finds a program of months again, however long ago it began', async () => {
      await begin([conference({ endDate: '2027-07-30' })]);
      await check('2027-06-20T15:00:00.000Z', [conference({ date: '2027-06-20', endDate: '2027-07-30' })]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([1, 0, 0]);
      await check('2027-06-21T15:00:00.000Z', [conference({ date: '2027-06-20', endDate: '2027-07-30', status: 'declined' })]);
      expect(outlook.subjects()).toEqual([]);
    });

    it('changes an evening talk that loses its hours the day after, and does not cancel it', async () => {
      const talk = { date: '2027-02-09', startTime: '19:00', endTime: '20:00' };
      await begin([row(talk)]);
      await check('2027-02-11T15:00:00.000Z', [row({ date: talk.date })]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([1, 0, 0]);
      await check('2027-02-11T15:15:00.000Z', [row({ date: talk.date })]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([0, 0, 0]);
    });

    it('neither repeats nor removes an event that Outlook gives no end for', async () => {
      await begin([row({ date: '2027-02-10' }), conference()]);
      outlook.answer = ({ end: _end, ...event }) => event;
      await check('2027-02-09T15:00:00.000Z', [row({ date: '2027-02-10' })]);
      expect([changes('PATCH'), changes('POST'), changes('DELETE')]).toEqual([0, 0, 0]);
    });
  });

  it('is the same when Outlook gives whole days as UTC instants', async () => {
    const utc = (time) => ({ dateTime: time.dateTime.replace('T00:00:00', 'T06:00:00'), timeZone: 'UTC' });
    outlook.answer = (event) => (event.isAllDay ? { ...event, start: utc(event.start), end: utc(event.end) } : event);
    await checksAround('2027-02-10', '2027-02-13', speaking([row({ date: '2027-02-10', endDate: '2027-02-13' }), row({ id: 't2', eventName: 'Second Summit', date: '2027-02-11' })]));
    expect([changes('POST'), changes('DELETE')]).toEqual([2, 0]);
  });

  it('is left alone when an older block of a conference that is still on has Outlook read from before it', async () => {
    const talks = [row({ date: '2027-02-09', startTime: '19:00', endTime: '20:00' }), row({ id: 't2', eventName: 'Second Summit', date: '2027-02-08', endDate: '2027-02-14' })];
    await checksAround('2027-02-08', '2027-02-14', speaking(talks));
    expect([changes('POST'), changes('DELETE')]).toEqual([2, 0]);
    expect(outlook.subjects()).toEqual(['Speaking: Example Summit', 'Speaking: Second Summit']);
  });
});

describe('settings', () => {
  it.each([
    [{}, /Nothing in this save/],
    [{ refreshToken: 'x' }, /Nothing in this save/],
    [{ clientId: 'not an id' }, /application id is 32/],
    [{ send: { articles: true } }, /what goes out/],
    [{ send: { talks: 'no' } }, /true or false/],
    [{ invite: { enabled: true, address: '' } }, /one whole email address/],
    [{ invite: { enabled: true, address: 'a@b.example, c@d.example' } }, /one whole email address/],
  ])('refuses %j', async (body, sentence) => {
    const res = await save(body);
    expect(res.status).toBe(400);
    expect(res.error).toMatch(sentence);
    expect(stored()).toBeNull();
  });

  it('switches one group off without touching the others, and never names the work address in an audit row', async () => {
    await save({ send: { holds: false } });
    const { connection } = await save({ invite: { enabled: true, address: ` ${WORK} ` } });
    expect(connection.send).toMatchObject({ holds: false, talks: true });
    expect(connection.invite).toEqual({ enabled: true, address: WORK });
    expect(JSON.stringify(store.audit)).not.toContain(WORK);
  });

  it('keeps the application id while Outlook is connected', async () => {
    await connected();
    expect((await save({ clientId: '00000000-0000-0000-0000-000000000002' })).status).toBe(400);
    expect((await save({ clientId: APP })).status).toBe(200);
  });
});

describe('disconnecting', () => {
  it('takes the calendar out and forgets the sign-in', async () => {
    await connected();
    expect(await act('disconnect')).toMatchObject({ cleared: true, connection: { status: 'off', account: '', clientId: APP } });
    expect(outlook.calendars.size).toBe(0);
    for (const field of ['refreshToken', 'accessToken', 'calendarId', 'deviceCode']) expect(stored()).not.toHaveProperty(field);
  });

  it('takes only its own blocks out of a calendar the owner uses too', async () => {
    await connected();
    [...outlook.calendars.values()][0].set('own', { subject: 'Lunch' });
    await act('disconnect');
    expect(outlook.subjects()).toEqual(['Lunch']);
  });

  it('forgets the sign-in even when Outlook does not answer, and says the blocks are still there', async () => {
    await connected();
    outlook.refuse = () => true;
    expect(await act('disconnect')).toMatchObject({ cleared: false, connection: { status: 'off' } });
    expect(stored()).not.toHaveProperty('refreshToken');
  });

  it('knows no other step', async () => {
    expect((await act('toString')).status).toBe(404);
  });
});
