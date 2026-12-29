/**
 * The calendar aggregate (ADR 0033 §4). What must hold: every source is one
 * collector over a fake store, a collector that fails costs its own items and
 * adds a warning, an unprovisioned Ambassador container is silence rather
 * than a warning, and the route validates its window before reading.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  collectAmbassadorDeadlines,
  collectCalendar,
  collectCertifications,
  collectContentSchedules,
  collectListenAndLearnReleases,
  collectNewsletterIssues,
  collectSocialPosts,
  collectSpeakingEvents,
  collectorsFor,
  createCalendarHandlers,
  parseWindow,
  dayBounds,
  toInstant,
} from './calendar.js';

const FROM = new Date('2026-10-01T00:00:00.000Z');
const TO = new Date('2026-11-01T00:00:00.000Z');
const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

/** A store whose queryDocs answers by container; `rows` maps container → rows or Error. */
const storeOf = (rows) => ({
  queryDocs: vi.fn(async (container) => {
    const value = rows[container];
    if (value instanceof Error) throw value;
    return value ?? [];
  }),
});

/** A newsletter issue as the collector reads it: its id, status, subject and the instants that place it. */
const issueRow = (id, status, subject, when) => ({ id, status, subject, ...when });

describe('toInstant', () => {
  it('reads a calendar date as an all-day UTC midnight and an ISO instant as timed', () => {
    expect(toInstant('2026-10-05')).toEqual({
      iso: '2026-10-05T00:00:00.000Z',
      allDay: true,
    });
    expect(toInstant('2026-10-05T09:30:00.000Z')).toEqual({
      iso: '2026-10-05T09:30:00.000Z',
      allDay: false,
    });
    expect(toInstant({ seconds: 1780000000 })).toEqual({
      iso: new Date(1780000000000).toISOString(),
      allDay: false,
    });
    expect(toInstant('not a date')).toBeNull();
    expect(toInstant(null)).toBeNull();
  });

  it('day bounds take the day after `to` so a bare date on the last day is included', () => {
    expect(dayBounds(FROM, new Date('2026-10-31T12:00:00.000Z'))).toEqual({
      fromDay: '2026-10-01',
      toDay: '2026-11-01',
    });
  });
});

describe('collectors', () => {
  it('speaking: a talk with hours is timed, with none it takes the day, and one over several days keeps its days', async () => {
    const hours = { startTime: '10:30', endTime: '11:15', timeZone: 'America/Chicago' };
    const store = storeOf({
      speakerevents: [
        { id: 'timed', eventName: 'Timed', date: '2026-10-20', status: 'accepted', topic: 'Zero trust', ...hours },
        { id: 'whole', eventName: 'Whole day', date: '2026-10-21', status: 'accepted' },
        { id: 'days', eventName: 'Three days', date: '2026-10-22', endDate: '2026-10-24', status: 'accepted', ...hours },
      ],
    });
    const items = await collectSpeakingEvents({ store, from: FROM, to: TO });
    expect(items.map((i) => [i.sourceId, i.start, i.end, i.allDay, i.meta.timeZone])).toEqual([
      ['timed', '2026-10-20T15:30:00.000Z', '2026-10-20T16:15:00.000Z', false, 'America/Chicago'],
      ['whole', '2026-10-21T00:00:00.000Z', null, true, null],
      ['days', '2026-10-22T00:00:00.000Z', '2026-10-24T00:00:00.000Z', true, null],
    ]);
    expect(items[0].meta.topic).toBe('Zero trust');
  });

  it('content: scheduled items, failed when the time has passed, and published by publishedAt', async () => {
    const store = {
      queryDocs: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'a',
            Title: 'Future',
            contentStatus: 'approved',
            scheduledPublishDate: '2099-10-10T09:00:00.000Z',
          },
          {
            id: 'b',
            title: 'Overdue',
            contentStatus: 'approved',
            scheduledPublishDate: '2026-10-02T09:00:00.000Z',
          },
          {
            id: 'c',
            title: 'Rejected',
            contentStatus: 'rejected',
            scheduledPublishDate: '2026-10-03T09:00:00.000Z',
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'd',
            Title: 'Went live',
            contentStatus: 'published',
            Live: true,
            publishedAt: '2026-10-04T10:00:00.000Z',
          },
        ]),
    };
    const items = await collectContentSchedules({
      store,
      from: FROM,
      to: new Date('2100-01-01T00:00:00.000Z'),
    });
    expect(items.map((i) => [i.id, i.status])).toEqual([
      ['content:a', 'scheduled'],
      ['content:b', 'failed'],
      ['content:d:published', 'published'],
    ]);
    expect(items[0].href).toBe('/admin/review-queue/a?source=content');
    expect(items[1].meta.error).toMatch(/not live/);
  });

  it('content: a scheduled post whose Live is null or missing counts as not live', async () => {
    const store = {
      queryDocs: vi
        .fn()
        .mockResolvedValueOnce([
          { id: 'n', Title: 'Null Live', contentStatus: 'approved', Live: null, scheduledPublishDate: '2099-10-10T09:00:00.000Z' },
          { id: 'm', Title: 'No Live', contentStatus: 'approved', scheduledPublishDate: '2099-10-11T09:00:00.000Z' },
        ])
        .mockResolvedValueOnce([]),
    };
    const items = await collectContentSchedules({ store, from: FROM, to: new Date('2100-01-01T00:00:00.000Z') });
    const scheduledSql = store.queryDocs.mock.calls[0][1];
    // `c.Live != true` is undefined in Cosmos for a null Live, which drops the row.
    expect(scheduledSql).toContain('(NOT IS_BOOL(c.Live) OR c.Live = false)');
    expect(scheduledSql).not.toContain('c.Live != true');
    expect(items.map((i) => i.id)).toEqual(['content:n', 'content:m']);
  });

  it('newsletter: scheduled by scheduledAt, sent by sentAt, drafts never', async () => {
    const store = storeOf({
      newsletters: [
        issueRow('issue-2026-10-06', 'scheduled', 'Next', {
          scheduledAt: '2026-10-06T14:00:00.000Z',
        }),
        issueRow('issue-2026-09-29', 'sent', 'Last', {
          sentAt: '2026-10-01T14:00:00.000Z',
          scheduledAt: '2026-09-29T14:00:00.000Z',
        }),
        issueRow('issue-2026-10-07', 'draft', 'Draft', { scheduledAt: '2026-10-07T14:00:00.000Z' }),
      ],
    });
    const items = await collectNewsletterIssues({ store, from: FROM, to: TO });
    expect(items.map((i) => [i.id, i.status, i.start])).toEqual([
      ['newsletter:issue-2026-10-06', 'scheduled', '2026-10-06T14:00:00.000Z'],
      ['newsletter:issue-2026-09-29', 'sent', '2026-10-01T14:00:00.000Z'],
    ]);
    expect(items[0].href).toContain('issue=issue-2026-10-06');
  });

  it('social: every status, sync failures read as failed, caption and platforms carried', async () => {
    const store = storeOf({
      social_posts: [
        {
          id: 's1',
          caption: 'Hello',
          status: 'scheduled',
          scheduledAt: '2026-10-10T15:00:00.000Z',
          platforms: ['linkedin'],
        },
        {
          id: 's2',
          caption: 'Broken',
          status: 'scheduled',
          syncStatus: 'failed',
          syncError: 'Publer 500',
          scheduledAt: '2026-10-11T15:00:00.000Z',
        },
      ],
    });
    const items = await collectSocialPosts({ store, from: FROM, to: TO });
    expect(items[0]).toMatchObject({
      kind: 'social',
      status: 'scheduled',
      meta: { platforms: ['linkedin'], caption: 'Hello' },
    });
    expect(items[1]).toMatchObject({
      status: 'failed',
      meta: { error: 'Publer 500' },
    });
  });

  it('speaking: the event date and a CFP deadline are two items, calendar dates all-day', async () => {
    const store = storeOf({
      speakerevents: [
        {
          id: 'e1',
          eventName: 'Example Conference',
          date: '2026-10-20',
          endDate: '2026-10-21',
          cfpDeadline: '2026-10-05',
          status: 'accepted',
        },
      ],
    });
    const items = await collectSpeakingEvents({ store, from: FROM, to: TO });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'speaking:e1',
      kind: 'speaking',
      allDay: true,
      start: '2026-10-20T00:00:00.000Z',
      end: '2026-10-21T00:00:00.000Z',
      status: 'approved',
      href: '/admin/speaking?talk=e1',
      sourceId: 'e1',
      sourceCollection: 'speakerevents',
      meta: { label: 'APPROVED', talkStatus: 'accepted' },
    });
    expect(items[1]).toMatchObject({
      id: 'speaking:e1:cfp',
      kind: 'cfp-deadline',
      title: 'CFP deadline: Example Conference',
      allDay: true,
      status: 'deadline',
      href: '/admin/speaking?talk=e1',
      sourceId: 'e1',
      sourceCollection: 'speakerevents',
    });
    const [, , params] = store.queryDocs.mock.calls[0];
    expect(params).toEqual([
      { name: '@fromDay', value: '2026-10-01' },
      { name: '@toDay', value: '2026-11-02' },
    ]);
  });

  it('speaking: idea and proposed show as PENDING, accepted as APPROVED, others keep their word', async () => {
    const talk = (id, status) => ({ id, eventName: `Example ${id}`, date: '2026-10-10', status });
    const store = storeOf({
      speakerevents: [
        talk('a', 'idea'),
        talk('b', 'proposed'),
        talk('c', 'accepted'),
        talk('d', 'declined'),
        talk('n', 'not_going'),
        talk('e', undefined),
      ],
    });
    const items = await collectSpeakingEvents({ store, from: FROM, to: TO });
    expect(items.map((it) => [it.sourceId, it.status, it.meta.label])).toEqual([
      ['a', 'pending', 'PENDING'],
      ['b', 'pending', 'PENDING'],
      ['c', 'approved', 'APPROVED'],
      ['d', 'declined', 'DECLINED'],
      ['n', 'declined', 'NOT GOING'],
      ['e', 'pending', 'PENDING'],
    ]);
    expect(items.every((it) => it.end === null)).toBe(true);
  });

  it('speaking: a talk over several days that began before the window still shows in it', async () => {
    const talk = (id, date, endDate) => ({ id, eventName: `Example ${id}`, date, endDate, status: 'accepted' });
    const store = storeOf({
      speakerevents: [
        talk('runs-in', '2026-09-29', '2026-10-02'),
        talk('ended-before', '2026-09-28', '2026-09-30'),
        talk('one-day-before', '2026-09-29', undefined),
      ],
    });
    const items = await collectSpeakingEvents({ store, from: FROM, to: TO });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'speaking:runs-in',
      start: '2026-09-29T00:00:00.000Z',
      end: '2026-10-02T00:00:00.000Z',
      allDay: true,
    });
    const [, query] = store.queryDocs.mock.calls[0];
    expect(query).toContain('c.endDate >= @fromDay');
  });

  it('certifications: expiration and renewal dates, each its own item', async () => {
    const store = storeOf({
      certifications: [
        {
          id: 'c1',
          name: 'AZ-104',
          expDate: '2026-10-15T00:00:00.000Z',
          renewalDate: '2026-10-01',
        },
      ],
    });
    const items = await collectCertifications({ store, from: FROM, to: TO });
    expect(items.map((i) => i.title)).toEqual(['Expires: AZ-104', 'Renew: AZ-104']);
    // Each opens the certification itself, over the Renewals tab.
    expect(items.map((i) => i.href)).toEqual([
      '/admin/certifications?tab=dates&certification=c1',
      '/admin/certifications?tab=dates&certification=c1',
    ]);
    expect(items.every((i) => i.status === 'deadline')).toBe(true);
  });

  it.each(['2026-10-15', '2026-10-15T00:00:00.000Z', '2026-10-15T05:00:00.000Z'])(
    'certifications: an end date stored as %s is that whole day',
    async (expDate) => {
      const store = storeOf({ certifications: [{ id: 'c1', name: 'AZ-104', expDate }] });
      const items = await collectCertifications({ store, from: FROM, to: TO });
      expect(items.map(({ start, allDay }) => ({ start, allDay }))).toEqual([
        { start: '2026-10-15T00:00:00.000Z', allDay: true },
      ]);
    }
  );

  it('ambassador: an unprovisioned container is an empty answer, other failures throw', async () => {
    const missing = Object.assign(new Error('Resource Not Found'), {
      code: 404,
    });
    expect(
      await collectAmbassadorDeadlines({
        store: storeOf({ ambassador: missing }),
        from: FROM,
        to: TO,
      })
    ).toEqual([]);
    await expect(
      collectAmbassadorDeadlines({
        store: storeOf({ ambassador: new Error('throttled') }),
        from: FROM,
        to: TO,
      })
    ).rejects.toThrow('throttled');
    const items = await collectAmbassadorDeadlines({
      store: storeOf({
        ambassador: [
          {
            // An application has no programName (#1886); its title names the program.
            id: 'app1',
            title: 'Example Program',
            submissionDeadline: '2026-10-31',
            renewalDate: '2027-01-01',
          },
        ],
      }),
      from: FROM,
      to: TO,
    });
    expect(items).toEqual([
      expect.objectContaining({
        title: 'Submit: Example Program',
        kind: 'ambassador',
        allDay: true,
        href: '/admin/ambassador?tab=applications&application=app1',
      }),
    ]);
  });

  it("ambassador: an open application is listed on its program's closing date until the owner types their own", async () => {
    const program = (id, name, closes) => ({
      id,
      name,
      applicationWindow: { opens: null, closes, note: "" },
    });
    const open = (id, programId, extra) => ({
      id,
      programId,
      title: "An older name",
      stateModel: 2,
      status: "interested",
      ...extra,
    });
    const programs = [
      program("program-example", "Example Program", "2026-10-20"),
      program("program-second", "Second Program", "2027-06-30"),
    ];
    const applications = [
      // Started before the program had a date: nothing stored.
      open("empty", "program-example", { submissionDeadline: null }),
      // Still holds the date the program gave it; the program has since moved outside the window.
      open("moved", "program-second", {
        submissionDeadline: "2026-10-22",
        deadlineFromProgram: "2026-10-22",
      }),
      // The owner's own date stays.
      open("typed", "program-second", {
        submissionDeadline: "2026-10-25",
        deadlineFromProgram: null,
      }),
      open("orphan", "program-gone", {
        submissionDeadline: "2026-10-26",
        deadlineFromProgram: "2026-10-26",
      }),
    ];
    const store = {
      queryDocs: vi.fn(async (_container, query) =>
        query.includes("c.docType = 'program'") ? programs : applications,
      ),
    };
    const at = (day) => () => new Date(`${day}T12:00:00.000Z`);
    const items = await collectAmbassadorDeadlines({ store, from: FROM, to: TO, now: at("2026-10-05") });
    expect(
      items.map((i) => `${i.sourceId} ${i.start.slice(0, 10)} ${i.title}`).sort(),
    ).toEqual([
      "empty 2026-10-20 Submit: Example Program",
      // A program that could not be read leaves the stored date and the application's own title.
      "orphan 2026-10-26 Submit: An older name",
      "typed 2026-10-25 Submit: Second Program",
    ]);
    // Once the program's closing day has passed, an application that never held it is not listed on it.
    const later = await collectAmbassadorDeadlines({ store, from: FROM, to: TO, now: at("2026-10-28") });
    expect(later.map((i) => i.sourceId).sort()).toEqual(["orphan", "typed"]);
    // The applications of a program that closes inside the window are asked for by its id.
    const [, , params] = store.queryDocs.mock.calls[1];
    expect(params.find((p) => p.name === "@closing").value).toEqual(["program-example"]);
  });

  it("ambassador: shows a deadline only while the application is open, and a membership's dates from the cycle that was accepted", async () => {
    const row = (id, extra) => ({
      id,
      title: "Example Program",
      stateModel: 2,
      ...extra,
    });
    const items = await collectAmbassadorDeadlines({
      store: storeOf({
        ambassador: [
          // Submitted: the deadline no longer matters.
          row("sent", { status: "submitted", submissionDeadline: "2026-10-20" }),
          // Accepted: its own end date is the membership's.
          row("held", { status: "accepted", expirationDate: "2026-10-21" }),
          // A new application in the same record: the accepted cycle's dates are kept as `standing`.
          row("renewing", {
            status: "interested",
            submissionDeadline: "2026-10-22",
            expirationDate: null,
            standing: {
              state: "accepted",
              expirationDate: "2026-10-23",
              renewalDate: null,
            },
          }),
          // Denied: the end date is the day the window reopens, not an expiry.
          row("refused", { status: "denied", expirationDate: "2026-10-24" }),
        ],
      }),
      from: FROM,
      to: TO,
    });
    expect(
      items
        .map((i) => `${i.sourceId} ${i.meta.deadline} ${i.start.slice(0, 10)}`)
        .sort(),
    ).toEqual([
      "held expirationDate 2026-10-21",
      "renewing expirationDate 2026-10-23",
      "renewing submissionDeadline 2026-10-22",
    ]);
  });

  it('audio: episodes by approvedAt', async () => {
    const store = storeOf({
      listen_and_learn_episodes: [
        {
          id: 'ep1',
          title: 'Identity',
          status: 'published',
          approvedAt: '2026-10-03T08:00:00.000Z',
          provider: 'azure',
        },
      ],
    });
    const items = await collectListenAndLearnReleases({
      store,
      from: FROM,
      to: TO,
    });
    expect(items[0]).toMatchObject({
      kind: 'audio',
      status: 'published',
      meta: { provider: 'azure' },
    });
  });
});

describe('collectCalendar', () => {
  it('a failing collector costs its items and adds a warning; the rest still answer, sorted by start', async () => {
    const collectors = {
      content: async () => [{ id: 'content:1', start: '2026-10-09T00:00:00.000Z' }],
      social: async () => {
        throw new Error('Cosmos down');
      },
      audio: async () => [{ id: 'audio:1', start: '2026-10-02T00:00:00.000Z' }],
    };
    const log = { warn: vi.fn() };
    const { items, warnings } = await collectCalendar({
      store: {},
      from: FROM,
      to: TO,
      collectors,
      log,
    });
    expect(items.map((i) => i.id)).toEqual(['audio:1', 'content:1']);
    // The collector's code, never its sentence: warnings reach the page (#945).
    expect(warnings).toEqual(['social: could not be read (Error)']);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('kinds narrows which collectors run', async () => {
    const content = vi.fn(async () => []);
    const social = vi.fn(async () => []);
    await collectCalendar({
      store: {},
      from: FROM,
      to: TO,
      collectors: { content, social },
      kinds: ['social'],
    });
    expect(content).not.toHaveBeenCalled();
    expect(social).toHaveBeenCalledTimes(1);
  });

  // The attend collector emits two item kinds (#2228). Every value is made up.
  const attendItems = [
    { id: 'attend:e1', kind: 'attend', start: '2026-10-20T00:00:00.000Z' },
    { id: 'attend:e1:closes', kind: 'attend-deadline', start: '2026-10-05T00:00:00.000Z' },
  ];

  it('kinds=attend-deadline runs the attend collector and keeps only its deadlines', async () => {
    const attend = vi.fn(async () => attendItems);
    const content = vi.fn(async () => []);
    const { items } = await collectCalendar({
      store: {},
      from: FROM,
      to: TO,
      collectors: { attend, content },
      kinds: ['attend-deadline'],
    });
    expect(attend).toHaveBeenCalledTimes(1);
    expect(content).not.toHaveBeenCalled();
    expect(items.map((i) => i.id)).toEqual(['attend:e1:closes']);
  });

  it('kinds=attend keeps every item the attend collector emits, deadlines included', async () => {
    const { items } = await collectCalendar({
      store: {},
      from: FROM,
      to: TO,
      collectors: { attend: async () => attendItems },
      kinds: ['attend'],
    });
    expect(items.map((i) => i.id)).toEqual(['attend:e1:closes', 'attend:e1']);
  });

  it('attend deadlines stay owner-only: without the attend collector there are none', async () => {
    const collectors = collectorsFor(
      { role: 'editor', user: { oid: 'u1' } },
      { attend: async () => attendItems, content: async () => [] }
    );
    const { items } = await collectCalendar({
      store: {},
      from: FROM,
      to: TO,
      collectors,
      kinds: ['attend-deadline'],
    });
    expect(items).toEqual([]);
  });
});

describe('parseWindow kinds', () => {
  const query = (kinds) => ({
    get: (k) => ({ from: FROM.toISOString(), to: TO.toISOString(), kinds })[k] ?? null,
  });

  it('keeps both kinds the attend collector emits, and drops unknown ones', () => {
    expect(parseWindow(query('attend-deadline')).kinds).toEqual(['attend-deadline']);
    expect(parseWindow(query('attend,attend-deadline,nonsense')).kinds).toEqual([
      'attend',
      'attend-deadline',
    ]);
  });
});

describe('route', () => {
  const request = (query) => ({ query: { get: (k) => query[k] ?? null } });
  const allow = {
    requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, error: null })),
  };
  const deny = {
    requireRole: vi.fn(async () => ({ error: { status: 403, body: '{}' } })),
  };

  it('denies before reading anything', async () => {
    const store = storeOf({});
    const h = createCalendarHandlers({ guard: deny, store });
    const res = await h.read(request({ from: FROM.toISOString(), to: TO.toISOString() }), context);
    expect(res.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('validates the window: both instants, ordered, at most 100 days', async () => {
    const h = createCalendarHandlers({ guard: allow, store: storeOf({}) });
    expect((await h.read(request({ from: 'x', to: TO.toISOString() }), context)).status).toBe(400);
    expect(
      (await h.read(request({ from: TO.toISOString(), to: FROM.toISOString() }), context)).status
    ).toBe(400);
    expect(
      (await h.read(request({ from: '2026-01-01T00:00:00Z', to: '2026-12-01T00:00:00Z' }), context))
        .status
    ).toBe(400);
  });

  it('keeps the guard\'s refusal out of every cache, since this answer can carry private alerts', async () => {
    const refusal = {
      requireRole: vi.fn(async () => ({
        error: { status: 401, headers: { 'WWW-Authenticate': 'Bearer' }, body: '{"error":"no"}' },
      })),
    };
    const h = createCalendarHandlers({ guard: refusal, store: storeOf({}) });
    const res = await h.read(request({ from: FROM.toISOString(), to: TO.toISOString() }), context);
    expect(res.status).toBe(401);
    expect(res.body).toBe('{"error":"no"}');
    expect(res.headers).toEqual({ 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'private, no-store' });
  });

  it('answers items and warnings for a valid window', async () => {
    const collectors = {
      content: async () => [{ id: 'content:1', start: '2026-10-09T00:00:00.000Z' }],
      speaking: async () => {
        throw new Error('nope');
      },
    };
    const h = createCalendarHandlers({
      guard: allow,
      store: storeOf({}),
      collectors,
    });
    const res = await h.read(request({ from: FROM.toISOString(), to: TO.toISOString() }), context);
    const body = JSON.parse(res.body);
    expect(res.status).toBe(200);
    // The answer can carry the owner's private alerts, so no cache may keep it.
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(body.items).toHaveLength(1);
    expect(body.warnings).toEqual(['speaking: could not be read (Error)']);
    expect(body.total).toBe(1);
  });
});
