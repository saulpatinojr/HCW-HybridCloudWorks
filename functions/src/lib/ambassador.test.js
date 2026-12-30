/**
 * Ambassador (ADR 0033 §4): programs seed once, the application status
 * machine refuses a move it does not list and records the ones it allows,
 * evidence import is idempotent on (sourceModule, sourceId), readiness
 * explains its arithmetic and never promises acceptance, an absent container
 * is a 503 NOT_PROVISIONED and not a 500, and the role per verb holds.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { InvocationContext } from '@azure/functions';
import { MAX_PATCH_OPERATIONS } from './cosmos-client.js';
import {
  APPLICATION_STATUSES,
  OPEN_STATES,
  CSV_IMPORT_MAX_CHARS,
  CSV_READERS,
  DEFAULT_PROGRAMS,
  IMPORT_IDS_MAX,
  IMPORT_READERS,
  UNLOCKING_MEMBERSHIPS,
  computeReadiness,
  createAmbassadorHandlers,
  evidenceCountsToward,
  isHandEntered,
  isUnfiled,
  unfiledReason,
  UNFILED_MAX,
  readinessPeriod,
  trailingYear,
  importedEvidenceId,
  isNotProvisioned,
  parsePeriod,
  programGate,
  seedBackfillFor,
  SUPERSEDED_SEED_VALUES,
  currentSeedRevision,
  toCalendarDate,
  validateApplication,
  validateEvidence,
  validateProgram,
} from './ambassador.js';
import { withAgentAccess } from './agent-content/admin-access.js';
import { AGENT_USER, defaultCapabilities, generateKey } from './agent-content/keys.js';

const context = { log: vi.fn(), error: vi.fn() };
const NOW = new Date('2026-10-03T12:00:00.000Z');

// Seeded programs are picked from the catalogue by a trait only they have,
// never by name: this repository is public and names no real program outside
// the catalogue itself (programs.test.js checks the catalogue's own content).
const seedWith = (label, test) => {
  const found = DEFAULT_PROGRAMS.filter(test);
  if (found.length !== 1) throw new Error(`expected one seed ${label}, found ${found.length}`);
  return found[0];
};
const has = (program, requirementId) => program.requirements.some((r) => r.id === requirementId);
/** The seed additional to another, and that other. */
const CHILD = seedWith('with a parent', (p) => p.parentProgramId);
const PARENT = seedWith('that is a parent', (p) => p.id === CHILD.parentProgramId);
/** Every seed additional to that one, in catalogue order. */
const CHILDREN = DEFAULT_PROGRAMS.filter((p) => p.parentProgramId === PARENT.id);
/** The seed whose questions include a nominator's section; it has a `reach` requirement. */
const NOMINATED = seedWith('with a nomination section', (p) =>
  (p.applicationQuestions ?? []).some((q) => q.section.startsWith('Nomination ('))
);
/** The seed with a `reach` requirement and a `labs` one, its hands-on track. */
const FOUR_TRACKS = seedWith('with reach and labs', (p) => has(p, 'reach') && has(p, 'labs'));
/** The seed with a frequency grid among its questions. */
const GRID = seedWith('with a grid', (p) =>
  !p.parentProgramId && (p.applicationQuestions ?? []).some((q) => q.kind === 'scale')
);
const CREDITS = seedWith('scored in credits', (p) => p.scoring?.unit === 'credits');
const QUARTERLY = seedWith('with upkeep', (p) => p.upkeep);
const WAITLISTED = seedWith('with a waitlist', (p) => /waitlist/.test(p.applicationWindow?.note ?? ''));
/** Seeds with no parent, for the tests that need any program at all. */
const OPEN_SEED_IDS = DEFAULT_PROGRAMS.filter((p) => !p.parentProgramId).map((p) => p.id);
const [SEED_A, SEED_B, SEED_C] = OPEN_SEED_IDS.filter((id) => id !== PARENT.id);
/** The one CSV reader, a trainer's delivered classes; its id is product data. */
const [CLASS_READER] = Object.keys(CSV_READERS);
/**
 * The SHA-256 of a value's JSON: pins a published seed value that names a
 * program without this public file repeating it (programs.test.js does the
 * same). After a deliberate catalogue change, recompute it from the new value.
 */
const digestOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let counter = 0;
const fixed = { now: () => NOW, uuid: () => `id-${++counter}`, log: { error: vi.fn() } };

/** A guard that answers the given role for every call. */
const guardAs = (role) => ({
  requireRole: vi.fn(async (_request, required) => {
    const level = { viewer: 1, editor: 2, publisher: 3, super_admin: 4 };
    if (level[role] >= level[required]) {
      return { user: { oid: 'u1', email: 'owner@example.test' }, role, error: null };
    }
    return { user: null, role: null, error: { status: 403, body: '{}' } };
  }),
});

/**
 * A request as a route reads it. Headers are looked up by name, without
 * case, as the host's are; the user agent is `vitest`, and a header not
 * given is absent (null), so a route that reads If-Match sees none.
 */
const makeRequest = ({ query = {}, params = {}, body, headers = {} } = {}) => ({
  query: { get: (k) => query[k] ?? null },
  params,
  headers: {
    get: (name) => {
      const key = String(name).toLowerCase();
      const given = Object.entries(headers).find(([h]) => h.toLowerCase() === key);
      if (given) return given[1];
      return key === 'user-agent' ? 'vitest' : null;
    },
  },
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

/** An in-memory `ambassador` container plus whatever other containers a test seeds. */
function memStore(seed = {}) {
  const data = new Map(
    Object.entries(seed).map(([name, rows]) => [name, new Map(rows.map((r) => [r.id, r]))])
  );
  const table = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  return {
    data,
    queryDocs: vi.fn(async (name, query, params) => {
      const rows = [...table(name).values()];
      const param = (key) => params?.find((p) => p.name === key)?.value;
      // The import's look for a deleted row recorded from the same record (record-once.js).
      if (param('@sourceModule') !== undefined) {
        return rows
          .filter(
            (r) =>
              r.docType === param('@evidence') &&
              r.sourceModule === param('@sourceModule') &&
              r.sourceId === param('@sourceId') &&
              r.softDeletedAt
          )
          .slice(0, 1);
      }
      const docType = param('@docType');
      return docType ? rows.filter((r) => r.docType === docType && !r.softDeletedAt) : rows;
    }),
    readDoc: vi.fn(async (name, id) => table(name).get(id) || null),
    // The atomic insert: a second create of the same id is Cosmos's 409.
    createDoc: vi.fn(async (name, doc) => {
      if (table(name).has(doc.id)) throw Object.assign(new Error('Conflict'), { code: 409 });
      table(name).set(doc.id, doc);
      return doc;
    }),
    upsertDoc: vi.fn(async (name, doc) => {
      table(name).set(doc.id, doc);
      return doc;
    }),
    patchDoc: vi.fn(async (name, id, updates) => {
      const next = { ...table(name).get(id), ...updates };
      table(name).set(id, next);
      return next;
    }),
  };
}

const parse = (res) => JSON.parse(res.body);

describe('calendar dates and periods', () => {
  it('keeps a plain day, takes the day of a timestamp, and refuses an impossible one', () => {
    expect(toCalendarDate('2026-02-28')).toBe('2026-02-28');
    expect(toCalendarDate('2026-02-28T23:30:00.000Z')).toBe('2026-02-28');
    expect(toCalendarDate('2026-02-30')).toBeNull();
    expect(toCalendarDate('')).toBeNull();
  });

  it('reads a year or a range as a period', () => {
    expect(parsePeriod('2026')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
    expect(parsePeriod('2026-07-01..2027-06-30')).toEqual({
      start: '2026-07-01',
      end: '2027-06-30',
    });
    expect(parsePeriod('')).toBeNull();
  });
});

describe('validation', () => {
  it('rejects unknown fields on every kind, so a stray key never reaches the store', () => {
    expect(validateProgram({ name: 'X', bogus: 1 }).error).toMatch(/Unknown program field/);
    expect(validateApplication({ programId: 'p', bogus: 1 }).error).toMatch(
      /Unknown application field/
    );
    expect(validateEvidence({ title: 'T', date: '2026-01-01', bogus: 1 }).error).toMatch(
      /Unknown evidence field/
    );
  });

  it('checks dates and URLs and cleans lists', () => {
    expect(validateApplication({ programId: 'p', submissionDeadline: 'soon' }).error).toMatch(
      /submissionDeadline/
    );
    expect(
      validateEvidence({ title: 'T', date: '2026-01-01', url: 'javascript:alert(1)' }).error
    ).toMatch(/http/);
    const ok = validateEvidence({
      title: ' Talk ',
      date: '2026-05-01T09:00:00Z',
      technology: ['Azure', '', 7],
      metrics: { attendees: '120', reach: '' },
    });
    expect(ok.value).toMatchObject({
      title: 'Talk',
      date: '2026-05-01',
      sourceModule: 'manual',
      technology: ['Azure'],
      metrics: { attendees: 120, reach: null, views: null },
    });
    expect(
      validateProgram({
        name: 'P',
        requirements: [
          { label: 'Talks', evidenceTypes: ['speaking', 'nope'], minCount: '3', weight: 2 },
        ],
      }).value.requirements
    ).toEqual([
      {
        id: 'req-1',
        label: 'Talks',
        description: '',
        evidenceTypes: ['speaking'],
        minCount: 3,
        weight: 2,
      },
    ]);
  });
});

describe('the states', () => {
  it('lists the six application states, in the order an application meets them', () => {
    expect(APPLICATION_STATUSES).toEqual([
      'interested',
      'preparing',
      'ready',
      'submitted',
      'accepted',
      'denied',
    ]);
  });
});

describe('readiness', () => {
  const program = {
    id: 'p1',
    requirements: [
      { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 2, weight: 3 },
      { id: 'posts', label: 'Posts', evidenceTypes: ['content'], minCount: 1, weight: 1 },
    ],
  };
  const evidence = [
    { id: 'e1', title: 'A', date: '2026-03-01', sourceModule: 'speaking', programIds: [] },
    { id: 'e2', title: 'B', date: '2026-04-01', sourceModule: 'speaking', programIds: ['p1'] },
    { id: 'e3', title: 'C', date: '2025-01-01', sourceModule: 'speaking', programIds: ['other'] },
    { id: 'e4', title: 'D', date: '2026-02-01', sourceModule: 'content', softDeletedAt: 'x' },
  ];

  it('counts relevant evidence per requirement, weights the score and explains it', () => {
    const r = computeReadiness(program, evidence, { today: '2026-10-03' });
    expect(r.requirements.map((row) => [row.id, row.count, row.met])).toEqual([
      ['talks', 2, true],
      ['posts', 0, false],
    ]);
    expect(r.score).toBe(75);
    expect(r.missing).toEqual([{ id: 'posts', label: 'Posts', shortfall: 1 }]);
    expect(r.explanation).toContain('(3) over the total weight (4)');
    expect(r.explanation).toMatch(/does not promise/);
  });

  it('bounds the count by the period and drops the rolling-window warning when one is given', () => {
    const r = computeReadiness(program, evidence, {
      period: { start: '2026-04-01', end: '2026-12-31' },
      today: '2026-10-03',
    });
    expect(r.requirements[0].count).toBe(1);
    expect(r.expiring).toEqual([]);
    expect(r.period).toEqual({ start: '2026-04-01', end: '2026-12-31' });
  });

  describe('the period that is scored', () => {
    const talks = {
      id: 'program-example',
      requirements: [
        { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1, weight: 1 },
      ],
    };
    const talk = (id, date) => ({ id, title: id, date, sourceModule: 'speaking' });
    const rows = [
      talk('long-ago', '2024-06-01'),
      talk('just-outside', '2025-10-02'),
      talk('first-day', '2025-10-03'),
      talk('recent', '2026-09-01'),
      talk('today', '2026-10-03'),
      talk('tomorrow', '2026-10-04'),
    ];
    const counted = (options) =>
      computeReadiness(talks, rows, { today: '2026-10-03', ...options }).requirements[0].items.map(
        (item) => item.id
      );

    it('is the twelve months ending today when none is asked for, and says so with both dates', () => {
      const r = computeReadiness(talks, rows, { today: '2026-10-03' });
      expect(counted()).toEqual(['first-day', 'recent', 'today']);
      expect(r.period).toEqual({ start: '2025-10-03', end: '2026-10-03', default: true });
      expect(r.explanation).toContain(
        '1 of 1 requirements met in the twelve months from 2025-10-03 to 2026-10-03 (the default when no period is chosen).'
      );
    });

    it('is every date for `all`, as it was before the default', () => {
      const r = computeReadiness(talks, rows, { period: 'all', today: '2026-10-03' });
      expect(counted({ period: 'all' })).toHaveLength(6);
      expect(r.period).toBeNull();
      expect(r.explanation).toContain('with no date bound');
      expect(r.expiring).toEqual([]);
    });

    it('is the year or the range asked for, unmarked', () => {
      expect(counted({ period: parsePeriod('2024') })).toEqual(['long-ago']);
      const r = computeReadiness(talks, rows, { period: parsePeriod('2026'), today: '2026-10-03' });
      expect(r.period).toEqual({ start: '2026-01-01', end: '2026-12-31' });
      expect(r.explanation).toContain('between 2026-01-01 and 2026-12-31');
      expect(counted({ period: parsePeriod('2025-10-01..2025-10-02') })).toEqual(['just-outside']);
    });

    it('counts a certification whatever its issue date, and with none, and says so', () => {
      const certs = {
        id: 'program-example',
        requirements: [
          { id: 'certs', label: 'Certifications', evidenceTypes: ['certifications'], minCount: 3, weight: 1 },
          { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1, weight: 1 },
        ],
      };
      const cert = (id, date) => ({ id, title: id, date, sourceModule: 'certifications' });
      const held = [
        cert('issued-long-ago', '2022-07-31'),
        cert('issued-at-the-edge', '2025-10-20'),
        cert('issued-with-no-date', null),
        talk('long-ago', '2024-06-01'),
      ];
      const ids = (r, at) => r.requirements[at].items.map((item) => item.id);
      const byDefault = computeReadiness(certs, held, { today: '2026-10-03' });
      expect(ids(byDefault, 0)).toEqual(['issued-long-ago', 'issued-at-the-edge', 'issued-with-no-date']);
      expect(byDefault.requirements[0].met).toBe(true);
      // Every other row is still held to the period by its date.
      expect(ids(byDefault, 1)).toEqual([]);
      expect(byDefault.explanation).toContain('A certification counts whatever its issue date.');
      // A certification inside the first sixty days of the window is not "about to stop counting".
      expect(byDefault.expiring).toEqual([]);
      // The same for a period that was asked for.
      const asked = computeReadiness(certs, held, { period: parsePeriod('2026'), today: '2026-10-03' });
      expect(ids(asked, 0)).toHaveLength(3);
      // A deleted certification row, or one filed under another program, still does not count.
      const others = [
        { ...cert('deleted', '2026-01-01'), softDeletedAt: '2026-02-01T00:00:00Z' },
        { ...cert('elsewhere', '2026-01-01'), programIds: ['program-other'] },
      ];
      expect(ids(computeReadiness(certs, others, { today: '2026-10-03' }), 0)).toEqual([]);
      // With no certification counted, and with every date read, the sentence is left out.
      expect(computeReadiness(talks, rows, { today: '2026-10-03' }).explanation).not.toContain('A certification');
      expect(computeReadiness(certs, held, { period: 'all', today: '2026-10-03' }).explanation).not.toContain(
        'A certification'
      );
    });

    it('reads `?period=`: nothing or nonsense is the default, `all` is every date', () => {
      expect(readinessPeriod('')).toBeNull();
      expect(readinessPeriod(null)).toBeNull();
      expect(readinessPeriod('soon')).toBeNull();
      expect(readinessPeriod(' all ')).toBe('all');
      expect(readinessPeriod('ALL')).toBe('all');
      expect(readinessPeriod(' All ')).toBe('all');
      expect(parsePeriod('ALL')).toBeNull();
      expect(readinessPeriod('allx')).toBeNull();
      expect(readinessPeriod('2026')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
      // The evidence list reads the same text with parsePeriod, where `all` is no filter.
      expect(parsePeriod('all')).toBeNull();
    });

    it('steps back from a leap day to the last day of February', () => {
      expect(trailingYear('2028-02-29')).toEqual({ start: '2027-02-28', end: '2028-02-29' });
      expect(trailingYear('2026-12-17')).toEqual({ start: '2025-12-17', end: '2026-12-17' });
    });

    it('still lists what is about to stop counting in the default window', () => {
      const r = computeReadiness(talks, rows, { today: '2026-10-03' });
      // The window's first sixty days: 2025-10-03 to 2025-12-02.
      expect(r.expiring).toEqual([
        { id: 'first-day', title: 'first-day', date: '2025-10-03', agesOutAfter: '2025-12-02' },
      ]);
    });
  });

  describe('what holds on verified rows alone', () => {
    const twoParts = {
      id: 'program-example',
      requirements: [
        { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 2, weight: 3 },
        { id: 'posts', label: 'Posts', evidenceTypes: ['content'], minCount: 1, weight: 1 },
      ],
    };
    const row = (id, sourceModule, verificationStatus) => ({
      id,
      title: id,
      date: '2026-09-01',
      sourceModule,
      ...(verificationStatus ? { verificationStatus } : {}),
    });

    it('keeps the score and reports a lower verified score when a requirement is met only on unverified rows', () => {
      const r = computeReadiness(
        twoParts,
        [
          row('t1', 'speaking', 'verified'),
          row('t2', 'speaking', 'unverified'),
          row('p1', 'content', 'verified'),
        ],
        { today: '2026-10-03' }
      );
      expect(r.score).toBe(100);
      expect(r.verifiedScore).toBe(25);
      expect(r.requirements.map((q) => [q.id, q.count, q.met, q.verifiedCount, q.verifiedMet])).toEqual([
        ['talks', 2, true, 1, false],
        ['posts', 1, true, 1, true],
      ]);
      expect(r.missing).toEqual([]);
      expect(r.explanation).toContain(
        '1 requirement is met only because of evidence that is not yet verified; counting verified evidence alone, the score is 25.'
      );
    });

    it('reads a row with no status as not yet verified, and says so in the plural', () => {
      const r = computeReadiness(
        twoParts,
        [row('t1', 'speaking'), row('t2', 'speaking'), row('p1', 'content')],
        { today: '2026-10-03' }
      );
      expect(r.score).toBe(100);
      expect(r.verifiedScore).toBe(0);
      expect(r.explanation).toContain('2 requirements are met only because of evidence that is not yet verified');
    });

    it('says nothing rests on unverified rows when every met requirement is met on verified ones', () => {
      const r = computeReadiness(
        twoParts,
        [row('t1', 'speaking', 'verified'), row('t2', 'speaking', 'verified')],
        { today: '2026-10-03' }
      );
      expect(r.score).toBe(75);
      expect(r.verifiedScore).toBe(75);
      expect(r.explanation).toContain(
        'No requirement is met only because of evidence that is not yet verified.'
      );
    });

    it('splits a program scored in credits by verified credits', () => {
      const credits = (id, amount, verificationStatus) => ({
        id,
        title: id,
        date: '2026-09-01',
        sourceModule: 'manual',
        metrics: { credits: amount },
        verificationStatus,
      });
      const r = computeReadiness(
        CREDITS,
        [credits('a', 12, 'verified'), credits('b', 10, 'unverified')],
        { today: '2026-10-03' }
      );
      // Thresholds of 10, 20, 25, ...: 22 credits in all, 12 of them verified.
      expect(r.requirements.slice(0, 3).map((q) => [q.count, q.met, q.verifiedCount, q.verifiedMet])).toEqual([
        [22, true, 12, true],
        [22, true, 12, false],
        [22, false, 12, false],
      ]);
      expect(r.verifiedScore).toBeLessThan(r.score);
      expect(r.explanation).toContain('1 requirement is met only because of evidence that is not yet verified');
    });
  });
});

describe('not provisioned', () => {
  it('turns a Cosmos 404 on the container into 503 NOT_PROVISIONED with the owner message', async () => {
    const error = Object.assign(new Error('Resource Not Found'), { code: 404 });
    expect(isNotProvisioned(error)).toBe(true);
    expect(isNotProvisioned(new Error('boom'))).toBe(false);
    const store = memStore();
    store.queryDocs.mockRejectedValue(error);
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const res = await h.listPrograms(makeRequest(), context);
    expect(res.status).toBe(503);
    expect(parse(res)).toEqual({
      code: 'NOT_PROVISIONED',
      message: 'Run terraform apply for the ambassador container',
    });
  });

  it('answers the fixed 500 with the host’s real invocation context, whose log methods cannot be called apart from it', async () => {
    // The Functions host hands every handler an InvocationContext. Its
    // `error` reads private state and throws when taken off the context and
    // called on its own, which a plain `{ error: vi.fn() }` cannot show.
    const lines = [];
    const real = new InvocationContext({
      invocationId: 'inv-example',
      functionName: 'cmsAmbassadorPrograms',
      logHandler: (level, ...args) => lines.push([level, ...args]),
    });
    const detached = real.error;
    expect(() => detached('x')).toThrow();

    const store = memStore();
    store.queryDocs.mockRejectedValue(
      Object.assign(new Error('secret-container-name refused program-example'), { code: 'ECONNRESET' })
    );
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const res = await h.listEvidence(makeRequest(), real);
    expect(res.status).toBe(500);
    expect(parse(res)).toEqual({ error: 'Failed to list evidence' });
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toBe('error');
    const logged = JSON.stringify(lines[0]);
    expect(logged).toContain('list evidence failed:');
    expect(logged).toContain('ECONNRESET');
    expect(logged).not.toContain('secret-container-name');
    expect(logged).not.toContain('program-example');
  });

  it('logs through the handlers’ own logger, called on that logger, when the context has no `error`', async () => {
    const seen = [];
    // A logger whose method needs its own object, as the host's context does.
    const log = {
      lines: seen,
      error(...args) {
        this.lines.push(args);
      },
    };
    const store = memStore();
    store.queryDocs.mockRejectedValue(new Error('boom'));
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed, log });
    for (const ctx of [undefined, null, {}]) {
      expect((await h.listEvidence(makeRequest(), ctx)).status).toBe(500);
    }
    expect(seen).toHaveLength(3);
  });

  it('keeps any other failure a 500', async () => {
    const store = memStore();
    store.queryDocs.mockRejectedValue(new Error('throttled'));
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    expect((await h.listPrograms(makeRequest(), context)).status).toBe(500);
  });
});

describe('programs', () => {
  const SEED_NAMES = DEFAULT_PROGRAMS.map((p) => p.name);

  it('ships the seed names exactly as published, in catalogue order', () => {
    expect(SEED_NAMES).toHaveLength(20);
    expect(digestOf(SEED_NAMES)).toBe('1b32daa4d28cfaf8e70ba64751271d8880b2f930c661d21c6694b5b5026a98b9');
  });

  it('seeds every default on the first read of an empty container, each editable and enabled', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const body = parse(await h.listPrograms(makeRequest(), context));
    expect(body.items.map((p) => p.name)).toEqual(SEED_NAMES);
    expect(body.items.map((p) => p.order)).toEqual(SEED_NAMES.map((_, i) => i + 1));
    expect(
      body.items.every((p) => p.enabled && p.docType === 'program' && p.requirements.length > 0)
    ).toBe(true);
    // Each seed is created atomically, never upserted.
    expect(store.createDoc).toHaveBeenCalledTimes(DEFAULT_PROGRAMS.length);
    expect(store.upsertDoc).not.toHaveBeenCalledWith(
      'ambassador',
      expect.objectContaining({ docType: 'program' })
    );
    // Every seeded requirement says it is a starting point.
    for (const program of DEFAULT_PROGRAMS) {
      for (const req of program.requirements) expect(req.description).toMatch(/Edit to match/);
    }
    // A second read seeds nothing.
    await h.listPrograms(makeRequest(), context);
    expect(store.createDoc).toHaveBeenCalledTimes(DEFAULT_PROGRAMS.length);
  });

  it('every seed passes its own validator, questions included, and none carries an answer', () => {
    for (const program of DEFAULT_PROGRAMS) {
      const body = Object.fromEntries(Object.entries(program).filter(([key]) => key !== 'id'));
      expect(validateProgram(body).error, program.id).toBeUndefined();
      expect(program.responses).toBeUndefined();
    }
    const sections = NOMINATED.applicationQuestions.map((q) => q.section);
    expect(sections.filter((s, i) => sections.indexOf(s) === i)).toEqual([
      'Profile Information',
      'Online Influence & Network',
      'Application Questions',
      'Technology Area',
      'Technical Expertise',
      'Nomination (filled in by your nominator)',
    ]);
    expect(NOMINATED.applicationQuestions.find((q) => q.kind === 'activities')).toMatchObject({
      kind: 'activities',
      maxItems: 24,
    });
    const grid = GRID.applicationQuestions.find((q) => q.kind === 'scale');
    expect(grid.rows).toHaveLength(15);
    expect(grid.options).toEqual(['Daily', 'Weekly', 'Monthly', 'Rarely', 'Never']);
    expect(GRID.applicationWindow).toEqual({
      opens: '2027-05-01',
      closes: '2027-07-31',
      note: expect.stringMatching(/^Applications May to 31 July 2027/),
    });
  });

  it('adds the seeds an existing container is missing, after the highest order, never touching what is stored', async () => {
    const stamp = NOW.toISOString();
    const stored = DEFAULT_PROGRAMS.slice(0, 7).map((program, index) => ({
      ...program,
      docType: 'program',
      enabled: index !== 4,
      order: index + 1,
      name: index === 0 ? 'First seed (my edit)' : program.name,
      createdAt: stamp,
      updatedAt: stamp,
    }));
    // The owner soft-deleted one seed; it must not come back.
    const gone = {
      ...DEFAULT_PROGRAMS[8],
      docType: 'program',
      enabled: false,
      order: 20,
      softDeletedAt: stamp,
    };
    const store = memStore({ ambassador: [...stored, gone] });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const body = parse(await h.listPrograms(makeRequest(), context));
    expect(body.items.map((p) => p.name)).toEqual([
      'First seed (my edit)',
      ...SEED_NAMES.slice(1, 8),
      // The ninth seed is the soft-deleted one.
      ...SEED_NAMES.slice(9),
    ]);
    expect(SEED_NAMES).toHaveLength(20);
    // Appended after the highest stored order (7), in seed order.
    expect(body.items.slice(7).map((p) => p.order)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(body.items.find((p) => p.id === stored[4].id).enabled).toBe(false);
    expect(store.createDoc).toHaveBeenCalledTimes(12);
    expect(store.data.get('ambassador').get(gone.id).softDeletedAt).toBe(stamp);
    // Nothing more on the next read.
    await h.listPrograms(makeRequest(), context);
    expect(store.createDoc).toHaveBeenCalledTimes(12);
  });

  it('two overlapping reads that both miss a seed leave the first insert, edits included, and never surface a soft-deleted one', async () => {
    const stamp = NOW.toISOString();
    const base = { docType: 'program', enabled: true, createdAt: stamp, updatedAt: stamp };
    const stored = DEFAULT_PROGRAMS.slice(0, 7).map((p, i) => ({ ...p, ...base, order: i + 1 }));
    const [eighth, ninth] = DEFAULT_PROGRAMS.slice(7, 9);
    // What the first read inserted and the owner then edited, and what it
    // inserted and the owner then soft-deleted — both present in the store
    // while this (second) read's list and first readDoc predate them.
    const edited = { ...eighth, ...base, seeded: true, order: 8, name: 'Eighth seed (my edit)' };
    const deleted = { ...ninth, ...base, seeded: true, order: 9, softDeletedAt: stamp };
    const store = memStore({ ambassador: [...stored, edited, deleted] });
    const listRows = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementationOnce(async (name, query, params) =>
      (await listRows(name, query, params)).filter((r) => ![eighth.id, ninth.id].includes(r.id))
    );
    const readRows = store.readDoc.getMockImplementation();
    const stale = new Set([eighth.id, ninth.id]);
    store.readDoc.mockImplementation(async (name, id) => {
      if (stale.has(id)) {
        stale.delete(id);
        return null;
      }
      return readRows(name, id);
    });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const body = parse(await h.listPrograms(makeRequest(), context));
    expect(body.items.find((p) => p.id === eighth.id).name).toBe('Eighth seed (my edit)');
    expect(body.items.find((p) => p.id === ninth.id)).toBeUndefined();
    expect(store.data.get('ambassador').get(eighth.id).name).toBe('Eighth seed (my edit)');
    expect(store.data.get('ambassador').get(ninth.id).softDeletedAt).toBe(stamp);
    expect(store.upsertDoc).not.toHaveBeenCalledWith(
      'ambassador',
      expect.objectContaining({ docType: 'program' })
    );
    // The two seeds the first read never inserted are created once each.
    expect(store.createDoc.mock.calls.map(([, doc]) => doc.id)).toEqual(
      DEFAULT_PROGRAMS.slice(7).map((p) => p.id)
    );
  });

  it('backfills a stored seed with the questions and scoring it gained, and nothing else', async () => {
    const stamp = NOW.toISOString();
    const [firstSeed, secondSeed] = DEFAULT_PROGRAMS;
    const management = CREDITS;
    const without = (program, ...keys) =>
      Object.fromEntries(Object.entries(program).filter(([key]) => !keys.includes(key)));
    const base = { docType: 'program', enabled: true, createdAt: stamp, updatedAt: '2026-01-01' };
    // A stored first seed the owner edited, from before the questions existed.
    const storedFirst = {
      ...without(firstSeed, 'applicationQuestions'),
      ...base,
      seeded: true,
      order: 1,
      name: 'First seed (my edit)',
      description: 'My own words.',
      requirements: [firstSeed.requirements[0]],
      enabled: false,
      membershipStatus: 'working',
      _etag: '"etag-first"',
    };
    // A stored seeded program carrying its own questions already.
    const own = [{ id: 'mine', section: 'S', prompt: 'My question', kind: 'text' }];
    const storedSecond = { ...secondSeed, ...base, seeded: true, order: 2, applicationQuestions: own };
    // The owner's own program under a seed's id: not seeded, left alone.
    const ownManagement = {
      ...without(management, 'scoring', 'applicationQuestions'),
      ...base,
      order: 3,
      name: 'My community',
    };
    // A seeded program whose scoring was never stored. Each is stamped at its
    // seed's current revision, as seededDoc stamps a fresh one.
    const otherSeeds = DEFAULT_PROGRAMS.filter(
      (p) => ![firstSeed.id, secondSeed.id, management.id].includes(p.id)
    ).map((p, i) => ({
      ...p,
      ...base,
      seeded: true,
      order: 10 + i,
      ...(SUPERSEDED_SEED_VALUES[p.id] ? { seedRevision: currentSeedRevision(p.id) } : {}),
    }));
    const store = memStore({ ambassador: [storedFirst, storedSecond, ownManagement, ...otherSeeds] });
    const log = { error: vi.fn(), info: vi.fn() };
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed, log });
    const body = parse(await h.listPrograms(makeRequest(), context));

    const first = body.items.find((p) => p.id === firstSeed.id);
    expect(first.applicationQuestions).toEqual(firstSeed.applicationQuestions);
    expect(first).toMatchObject({
      name: 'First seed (my edit)',
      description: 'My own words.',
      requirements: [firstSeed.requirements[0]],
      enabled: false,
      // The membership set by hand before the platform worked it out is not a
      // state any more: with no application, the program reads as not a member.
      membershipStatus: 'none',
      order: 1,
      updatedAt: stamp,
    });
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    // The owner edited the requirements, so revisions 2 to 4 of the first
    // seed replace nothing — but the row takes the stamp, once, as
    // SUPERSEDED_SEED_VALUES says every stored seed below its revision does.
    expect(store.patchDoc).toHaveBeenCalledWith(
      'ambassador',
      firstSeed.id,
      { applicationQuestions: firstSeed.applicationQuestions, seedRevision: 4, updatedAt: stamp },
      { ifMatch: '"etag-first"' }
    );
    expect(log.info).toHaveBeenCalledWith(
      '[ambassador] seed backfill: applicationQuestions, seedRevision'
    );
    // Its own questions stay; the owner's program is untouched; the management seed is absent, so added whole.
    expect(body.items.find((p) => p.id === secondSeed.id).applicationQuestions).toEqual(own);
    const mine = body.items.find((p) => p.id === management.id);
    expect(mine.name).toBe('My community');
    expect(mine.seeded).toBeUndefined();
    expect(mine.scoring).toBeUndefined();
    expect(mine.applicationQuestions).toBeUndefined();
    expect(store.upsertDoc).not.toHaveBeenCalledWith(
      'ambassador',
      expect.objectContaining({ docType: 'program' })
    );
    // Nothing more on the next read.
    await h.listPrograms(makeRequest(), context);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
  });

  it('backfills scoring on a stored seed that has none, through a store without ETags', async () => {
    const management = CREDITS;
    const stored = Object.fromEntries(Object.entries(management).filter(([k]) => k !== 'scoring'));
    const store = memStore({
      ambassador: [
        {
          ...stored,
          docType: 'program',
          enabled: true,
          seeded: true,
          seedRevision: currentSeedRevision(management.id),
          order: 1,
        },
      ],
    });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const body = parse(await h.listPrograms(makeRequest(), context));
    expect(body.items.find((p) => p.id === management.id).scoring).toEqual(management.scoring);
    expect(store.patchDoc).toHaveBeenCalledWith(
      'ambassador',
      management.id,
      { scoring: management.scoring, updatedAt: NOW.toISOString() },
      {}
    );
  });

  // #2040. The fill-in write is guarded by the record's ETag (the version
  // stamp the database puts on a record), so the database answers 412
  // ("precondition failed") when the record changed between the read and the
  // write. That is a lost race: the list is still answered.
  describe('a fill-in write that loses a race (#2040)', () => {
    const preconditionFailed = () => Object.assign(new Error('precondition failed'), { code: 412 });
    /** A stored seed from before it had scoring, so a read of the list fills scoring in. */
    const asRead = () => {
      const { scoring: _scoring, ...rest } = CREDITS;
      return {
        ...rest,
        docType: 'program',
        enabled: true,
        seeded: true,
        seedRevision: currentSeedRevision(CREDITS.id),
        order: 1,
        _etag: '"etag-read"',
      };
    };
    /** A store whose first fill-in write answers 412 after `winner` was stored, as a write that got there first leaves it. */
    const storeWhereAnotherWriteWon = (winner) => {
      const store = memStore({ ambassador: [asRead()] });
      store.patchDoc.mockImplementationOnce(async (name, id) => {
        store.data.get(name).set(id, winner);
        throw preconditionFailed();
      });
      return store;
    };
    const listWith = (store, log = fixed.log) => {
      const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed, log });
      return () => h.listPrograms(makeRequest(), { log: vi.fn(), error: vi.fn() });
    };
    const listed = (res) => parse(res).items.find((p) => p.id === CREDITS.id);

    it('still answers the list, with the record the other write stored and not the copy it read', async () => {
      const winner = {
        ...asRead(),
        name: 'Example Program (edited meanwhile)',
        enabled: false,
        _etag: '"etag-winner"',
      };
      const store = storeWhereAnotherWriteWon(winner);
      const log = { error: vi.fn(), info: vi.fn() };
      const list = listWith(store, log);
      const res = await list();
      expect(res.status).toBe(200);
      expect(parse(res).items).toHaveLength(DEFAULT_PROGRAMS.length);
      // The record as stored now: the other write's edit, not the copy that
      // is out of date. The field it still lacks is laid over it for this
      // answer only, so a listed built-in program always carries its fill-in.
      expect(listed(res)).toMatchObject({
        name: 'Example Program (edited meanwhile)',
        enabled: false,
        scoring: CREDITS.scoring,
      });
      // The guarded write was tried once, against the version that was read,
      // and nothing was written in its place.
      expect(store.patchDoc).toHaveBeenCalledTimes(1);
      expect(store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: '"etag-read"' });
      expect(store.data.get('ambassador').get(CREDITS.id)).toEqual(winner);
      expect(store.createDoc.mock.calls.map(([, doc]) => doc.id)).not.toContain(CREDITS.id);
      // The log line is a fixed sentence: no id, no field value.
      expect(log.info.mock.calls).toEqual([
        ['[ambassador] seed backfill lost a race; the stored record was read again'],
      ]);
      // The next read fills in what is still missing, on the record as it now is.
      const again = await list();
      expect(listed(again)).toMatchObject({
        name: 'Example Program (edited meanwhile)',
        scoring: CREDITS.scoring,
      });
      expect(store.patchDoc).toHaveBeenCalledTimes(2);
      expect(store.patchDoc.mock.calls[1][3]).toEqual({ ifMatch: '"etag-winner"' });
    });

    it('answers what another read of the list filled in first, and writes nothing more', async () => {
      const winner = { ...asRead(), scoring: CREDITS.scoring, _etag: '"etag-winner"' };
      const store = storeWhereAnotherWriteWon(winner);
      const list = listWith(store);
      const res = await list();
      expect(res.status).toBe(200);
      expect(listed(res).scoring).toEqual(CREDITS.scoring);
      await list();
      expect(store.patchDoc).toHaveBeenCalledTimes(1);
    });

    it('leaves the program out when the other write deleted it, and does not bring it back', async () => {
      const winner = { ...asRead(), softDeletedAt: NOW.toISOString() };
      const store = storeWhereAnotherWriteWon(winner);
      const res = await listWith(store)();
      expect(res.status).toBe(200);
      expect(listed(res)).toBeUndefined();
      expect(parse(res).items).toHaveLength(DEFAULT_PROGRAMS.length - 1);
      expect(store.createDoc.mock.calls.map(([, doc]) => doc.id)).not.toContain(CREDITS.id);
      expect(store.data.get('ambassador').get(CREDITS.id)).toEqual(winner);
    });

    it('raises an error from reading the record again: the list is not answered from the old copy', async () => {
      const store = storeWhereAnotherWriteWon({ ...asRead(), _etag: '"etag-winner"' });
      store.readDoc.mockRejectedValueOnce(new Error('connection reset'));
      const res = await listWith(store)();
      expect(res.status).toBe(500);
      expect(parse(res)).toEqual({ error: 'Failed to list programs' });
    });

    it('knows a lost race under either name the database client gives the 412', async () => {
      const store = memStore({ ambassador: [asRead()] });
      store.patchDoc.mockRejectedValueOnce(
        Object.assign(new Error('precondition failed'), { statusCode: 412 })
      );
      const res = await listWith(store)();
      expect(res.status).toBe(200);
      expect(listed(res).scoring).toEqual(CREDITS.scoring);
      expect(store.patchDoc).toHaveBeenCalledTimes(1);
    });

    it('still raises any other error from the write: the list fails as before, and nothing is read again', async () => {
      const failures = [
        Object.assign(new Error('too many requests'), { code: 429 }),
        Object.assign(new Error('conflict'), { code: 409 }),
        new Error('connection reset'),
      ];
      for (const failure of failures) {
        const store = memStore({ ambassador: [asRead()] });
        store.patchDoc.mockRejectedValueOnce(failure);
        const res = await listWith(store)();
        expect(res.status, failure.message).toBe(500);
        expect(parse(res)).toEqual({ error: 'Failed to list programs' });
        expect(store.patchDoc).toHaveBeenCalledTimes(1);
        expect(store.readDoc).not.toHaveBeenCalled();
      }
    });
  });

  it('scores a credits program by summing metrics.credits against each tier', () => {
    const program = CREDITS;
    expect(program.scoring).toMatchObject({ unit: 'credits' });
    expect(program.requirements.map((r) => r.minCount)).toEqual([10, 20, 25, 50, 75, 100]);
    const evidence = [
      { id: 'a', date: '2026-02-01', sourceModule: 'manual', metrics: { credits: 6 } },
      { id: 'b', date: '2026-03-01', sourceModule: 'manual', metrics: { credits: 3 } },
      { id: 'c', date: '2026-03-02', sourceModule: 'manual', metrics: { credits: 3 } },
      { id: 'd', date: '2026-03-03', sourceModule: 'speaking', metrics: { credits: 50 } },
      { id: 'e', date: '2026-03-04', sourceModule: 'manual', metrics: {} },
    ];
    const r = computeReadiness(program, evidence, { today: '2026-10-03' });
    expect(r.unit).toBe('credits');
    expect(r.requirements[0]).toMatchObject({ unit: 'credits', count: 12, met: true });
    expect(r.requirements[1]).toMatchObject({ count: 12, met: false });
    expect(r.missing[0]).toEqual({
      id: 'tier-20',
      label: 'Community Advocate (20 credits)',
      shortfall: 8,
    });
    expect(r.explanation).toMatch(/scored in credits/);
    // An item-count program keeps counting items and says so.
    const plain = computeReadiness(DEFAULT_PROGRAMS[0], evidence, { today: '2026-10-03' });
    expect(plain.unit).toBe('items');
    expect(plain.explanation).toMatch(/number of relevant evidence items/);
  });

  it('needs super_admin to change the catalogue, and disabling never deletes', async () => {
    const store = memStore();
    const editor = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    await editor.listPrograms(makeRequest(), context);
    expect(
      (
        await editor.patchProgram(
          makeRequest({ params: { id: SEED_A }, body: { enabled: false } }),
          context
        )
      ).status
    ).toBe(403);

    const admin = createAmbassadorHandlers({ guard: guardAs('super_admin'), store, ...fixed });
    const res = await admin.patchProgram(
      makeRequest({ params: { id: SEED_A }, body: { enabled: false, order: 9 } }),
      context
    );
    expect(parse(res).item).toMatchObject({ enabled: false, order: 9 });
    expect(store.data.get('ambassador').get(SEED_A).softDeletedAt).toBeUndefined();
    const audit = store.upsertDoc.mock.calls.find(
      ([c, d]) => c === 'admin_audit_logs' && d.action === 'ambassador_program_updated'
    );
    expect(audit[1]).toMatchObject({
      userEmail: 'owner@example.test',
      details: { programId: SEED_A },
    });
  });
});

describe('applications', () => {
  async function seeded(role = 'editor') {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs(role), store, ...fixed });
    await h.listPrograms(makeRequest(), context);
    return { store, h };
  }

  it('creates as interested with an opening history row, private by default', async () => {
    const { h } = await seeded();
    const res = await h.createApplication(
      makeRequest({ body: { programId: SEED_A } }),
      context
    );
    expect(res.status).toBe(200);
    expect(parse(res).item).toMatchObject({
      status: 'interested',
      private: true,
      programId: SEED_A,
      history: [{ from: null, to: 'interested', by: 'owner@example.test' }],
    });
    expect(parse(res).item).not.toHaveProperty('statusNote');
    expect(
      (await h.createApplication(makeRequest({ body: { programId: 'nope' } }), context)).status
    ).toBe(400);
  });

  /** A new application of `programId`, and a save of it that answers the parsed body with its status. */
  async function opened(h, programId) {
    const { id } = parse(await h.createApplication(makeRequest({ body: { programId } }), context));
    const save = async (body, headers) => {
      const res = await h.patchApplication(makeRequest({ params: { id }, body, headers }), context);
      return { status: res.status, ...parse(res) };
    };
    return { id, save };
  }

  describe('the submission deadline follows the program until the owner types their own', () => {
    /** Set the program's closing date in the store, as an edit on the Page or a catalogue update would. */
    const setCloses = (store, programId, closes) =>
      store.patchDoc('ambassador', programId, { applicationWindow: { opens: null, closes, note: '' } });
    const stored = (store, id) => store.data.get('ambassador').get(id);
    const listed = async (h, id) =>
      parse(await h.listApplications(makeRequest(), context)).items.find((a) => a.id === id);

    it('answers the program’s date as it is today, also one the program got after the application started', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, null);
      const { id } = await opened(h, SEED_B);
      expect(await listed(h, id)).toMatchObject({ submissionDeadline: null, deadlineFollowsProgram: true });

      await setCloses(store, SEED_B, '2027-03-31');
      expect(await listed(h, id)).toMatchObject({
        submissionDeadline: '2027-03-31',
        deadlineFollowsProgram: true,
      });
      await setCloses(store, SEED_B, '2027-02-28');
      const moved = await listed(h, id);
      expect(moved.submissionDeadline).toBe('2027-02-28');
      // The server's own note of what the program wrote is not answered.
      expect(moved).not.toHaveProperty('deadlineFromProgram');
    });

    it('keeps a typed date, and follows again once the box is emptied or holds the program’s date', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const { id, save } = await opened(h, SEED_B);

      const typed = (await save({ submissionDeadline: '2027-04-15' })).item;
      expect(typed).toMatchObject({ submissionDeadline: '2027-04-15', deadlineFollowsProgram: false });
      await setCloses(store, SEED_B, '2027-02-28');
      expect((await listed(h, id)).submissionDeadline).toBe('2027-04-15');

      const emptied = (await save({ submissionDeadline: null })).item;
      expect(emptied).toMatchObject({ submissionDeadline: '2027-02-28', deadlineFollowsProgram: true });

      await save({ submissionDeadline: '2027-04-15' });
      const handedBack = (await save({ submissionDeadline: '2027-02-28' })).item;
      expect(handedBack.deadlineFollowsProgram).toBe(true);
      await setCloses(store, SEED_B, '2027-01-31');
      expect((await listed(h, id)).submissionDeadline).toBe('2027-01-31');
    });

    it('a save of another box leaves the deadline following', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const { id, save } = await opened(h, SEED_B);
      await save({ notes: 'Still writing' });
      await setCloses(store, SEED_B, '2027-02-28');
      expect(await listed(h, id)).toMatchObject({
        submissionDeadline: '2027-02-28',
        deadlineFollowsProgram: true,
      });
    });

    it('writes down the date that applied at Submitted, and follows again when set back to Preparing', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const { id, save } = await opened(h, SEED_B);
      await setCloses(store, SEED_B, '2027-02-28');
      await save({ status: 'submitted' });
      expect(stored(store, id).submissionDeadline).toBe('2027-02-28');

      // The program moves on to its next window: the submitted application keeps its date.
      await setCloses(store, SEED_B, '2028-02-28');
      expect(await listed(h, id)).toMatchObject({
        submissionDeadline: '2027-02-28',
        deadlineFollowsProgram: false,
      });
      const reopened = (await save({ status: 'preparing' })).item;
      expect(reopened).toMatchObject({ submissionDeadline: '2028-02-28', deadlineFollowsProgram: true });
    });

    it('a submit that sends an empty deadline still writes down the program’s date; one that sends a date keeps it', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const first = await opened(h, SEED_B);
      await first.save({ status: 'submitted', submissionDeadline: null });
      expect(stored(store, first.id)).toMatchObject({
        submissionDeadline: '2027-03-31',
        deadlineFromProgram: '2027-03-31',
      });

      await setCloses(store, SEED_C, '2027-03-31');
      const second = await opened(h, SEED_C);
      await second.save({ status: 'submitted', submissionDeadline: '2027-04-15' });
      expect(stored(store, second.id)).toMatchObject({
        submissionDeadline: '2027-04-15',
        deadlineFromProgram: null,
      });
    });

    it('a new application in the same record starts from the program’s date as it is then', async () => {
      const { h, store } = await seeded('super_admin');
      await setCloses(store, SEED_B, '2027-03-31');
      const { id, save } = await opened(h, SEED_B);
      await save({ submissionDeadline: '2027-04-15' });
      await save({ status: 'submitted' });
      await save({ status: 'accepted' });
      await setCloses(store, SEED_B, '2028-03-31');
      const again = await save({ newCycle: true, statusOverride: true });
      expect(again.status).toBe(200);
      expect(stored(store, id)).toMatchObject({
        submissionDeadline: '2028-03-31',
        deadlineFromProgram: '2028-03-31',
      });
      expect(again.item).toMatchObject({ submissionDeadline: '2028-03-31', deadlineFollowsProgram: true });
    });

    it('a deadline sent while moving to another program is held against that program', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      await setCloses(store, SEED_C, '2027-06-30');
      const { id, save } = await opened(h, SEED_B);
      const moved = await save({ programId: SEED_C, submissionDeadline: '2027-06-30' });
      expect(moved.status).toBe(200);
      expect(stored(store, id).deadlineFromProgram).toBe('2027-06-30');
      expect(moved.item.deadlineFollowsProgram).toBe(true);
    });

    it('a create that sends the program’s own date follows it, as a save does', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const made = parse(
        await h.createApplication(
          makeRequest({ body: { programId: SEED_B, submissionDeadline: '2027-03-31' } }),
          context
        )
      );
      expect(made.item.deadlineFollowsProgram).toBe(true);
    });

    it('a date sent with the create is the owner’s, and a client cannot set the program’s mark', async () => {
      const { h, store } = await seeded();
      await setCloses(store, SEED_B, '2027-03-31');
      const made = parse(
        await h.createApplication(
          makeRequest({ body: { programId: SEED_B, submissionDeadline: '2027-04-15' } }),
          context
        )
      );
      expect(made.item).toMatchObject({ submissionDeadline: '2027-04-15', deadlineFollowsProgram: false });
      const refused = await h.patchApplication(
        makeRequest({ params: { id: made.id }, body: { deadlineFromProgram: '2027-03-31' } }),
        context
      );
      expect(refused.status).toBe(400);
      expect(stored(store, made.id).deadlineFromProgram).toBeNull();
    });
  });

  it('takes Submitted from the owner, never a state the platform sets, and records the move with its note', async () => {
    const { h, store } = await seeded();
    const { id, save } = await opened(h, SEED_B);

    // Accepted is reached from Submitted only.
    const refused = await save({ status: 'accepted' });
    expect(refused).toMatchObject({ status: 400, code: 'MOVE_NOT_ALLOWED', allowed: ['submitted'] });
    // Interested, Preparing and Ready are the platform's: asking for one changes nothing.
    const asked = await save({ status: 'ready', notes: 'Still writing' });
    expect(asked.item).toMatchObject({ status: 'interested', notes: 'Still writing' });
    expect(asked.item.history).toHaveLength(1);

    const submitted = (await save({ status: 'submitted', statusNote: 'Sent by the form' })).item;
    expect(submitted.history.map((row) => row.to)).toEqual(['interested', 'submitted']);
    expect(submitted.history[1]).toMatchObject({ from: 'interested', note: 'Sent by the form' });
    expect(submitted).toMatchObject({
      status: 'submitted',
      applicationDate: '2026-10-03',
      submittedAt: NOW.toISOString(),
      lifecycle: { mode: 'application', frozen: true, submittedAt: NOW.toISOString() },
    });
    expect(submitted.lifecycle.moves).toEqual(['preparing', 'accepted', 'denied']);
    expect(store.data.get('ambassador').get(id).statusNote).toBeUndefined();
  });

  it('freezes a submitted application: only its state changes, and Preparing reopens it', async () => {
    const { h } = await seeded();
    const { save } = await opened(h, SEED_B);
    await save({ status: 'submitted' });

    expect(await save({ notes: 'One more thing' })).toMatchObject({ status: 409, code: 'FROZEN' });
    expect(await save({ status: 'preparing', notes: 'Slipped in' })).toMatchObject({
      status: 409,
      code: 'FROZEN',
    });
    // A decision may carry its dates, and nothing else.
    expect(await save({ status: 'accepted', notes: 'Slipped in' })).toMatchObject({ status: 409 });

    const reopened = (await save({ status: 'preparing' })).item;
    expect(reopened.lifecycle).toMatchObject({ mode: 'application', frozen: false, submittedAt: null });
    expect(reopened.submittedAt).toBeNull();
    expect(reopened.history.at(-1)).toMatchObject({ from: 'submitted', to: 'preparing' });
    expect((await save({ notes: 'Editable again' })).item.notes).toBe('Editable again');
  });

  it('turns the record into a profile repository on Accepted, with the dates the decision carried', async () => {
    const { h } = await seeded();
    const { save } = await opened(h, SEED_B);
    await save({ status: 'submitted' });
    const accepted = (
      await save({ status: 'accepted', startDate: '2026-10-01', expirationDate: '2027-09-30' })
    ).item;
    expect(accepted).toMatchObject({
      status: 'accepted',
      decisionDate: '2026-10-03',
      startDate: '2026-10-01',
      expirationDate: '2027-09-30',
      lifecycle: { mode: 'profile', frozen: false, completion: null, moves: [], canStartNew: true },
    });
    const programs = parse(await h.listPrograms(makeRequest(), context)).items;
    expect(programs.find((p) => p.id === SEED_B)).toMatchObject({
      membershipStatus: 'active',
      membership: { state: 'active', startDate: '2026-10-01', endDate: '2027-09-30', needsDates: false },
    });

    // The vault takes dates and documents, and keeps the time of each save.
    const saved = (await save({ renewalDate: '2027-08-01', notes: 'Welcome call booked' })).item;
    expect(saved.status).toBe('accepted');
    expect(saved.history.at(-1)).toMatchObject({
      from: 'accepted',
      to: 'accepted',
      event: 'saved',
      note: 'Saved: renewalDate',
    });
    // No state shifts in profile mode: an open state is not a move from here.
    expect(await save({ status: 'preparing' })).toMatchObject({ status: 400, code: 'MOVE_NOT_ALLOWED' });
  });

  it('starts a new application in the same record, filing the finished cycle inside it', async () => {
    const { h, store } = await seeded();
    const { id, save } = await opened(h, SEED_B);
    await save({ responses: [{ questionId: 'q1', text: 'First answer' }], notes: 'Cycle one' });
    await save({ status: 'submitted' });
    await save({ status: 'accepted', startDate: '2026-10-01', expirationDate: '2026-11-15' });

    expect(await save({ newCycle: true, status: 'submitted' })).toMatchObject({ status: 400 });
    // It is a save of its own: a field sent with it would be cleared, so it is refused.
    expect(await save({ newCycle: true, notes: 'x' })).toMatchObject({ status: 400, code: 'ONE_CHANGE' });
    const renewed = (await save({ newCycle: true })).item;
    expect(renewed).toMatchObject({
      id,
      responses: [],
      notes: '',
      startDate: null,
      expirationDate: null,
      standing: { state: 'accepted', startDate: '2026-10-01', expirationDate: '2026-11-15' },
      lifecycle: { mode: 'application', frozen: false },
    });
    expect(OPEN_STATES).toContain(renewed.status);
    expect(renewed.pastCycles).toHaveLength(1);
    expect(renewed.pastCycles[0]).toMatchObject({
      state: 'accepted',
      closedAt: NOW.toISOString(),
      notes: 'Cycle one',
      responses: [{ questionId: 'q1', text: 'First answer' }],
      expirationDate: '2026-11-15',
    });
    // The membership keeps the dates of the cycle that was accepted: 43 days left reads as Renewal due.
    const membershipOf = async () =>
      parse(await h.listPrograms(makeRequest(), context)).items.find((p) => p.id === SEED_B).membership;
    expect(await membershipOf()).toMatchObject({ state: 'renewal_due', due: '2026-11-15', daysLeft: 43 });
    expect(store.data.get('ambassador').get(id).newCycle).toBeUndefined();
    // An open application is not a profile: nothing to file yet.
    expect(await save({ newCycle: true })).toMatchObject({ status: 400, code: 'NOT_DECIDED' });
  });

  it('holds a new application after Denied until the end date, when the window opens', async () => {
    const { h } = await seeded();
    const { save } = await opened(h, SEED_B);
    await save({ status: 'submitted' });
    const denied = (await save({ status: 'denied', expirationDate: '2027-01-01' })).item;
    expect(denied.lifecycle).toMatchObject({ mode: 'profile', canStartNew: false, startNewOpens: '2027-01-01' });
    expect(await save({ newCycle: true })).toMatchObject({
      status: 409,
      code: 'WINDOW_CLOSED',
      opens: '2027-01-01',
    });
    // The end date is the vault's to correct; once it has passed, the window is open.
    await save({ expirationDate: '2026-10-01' });
    const again = (await save({ newCycle: true })).item;
    expect(again.pastCycles[0]).toMatchObject({ state: 'denied', expirationDate: '2026-10-01' });
    expect(again.lifecycle.mode).toBe('application');
  });

  it('lets a super_admin correct a decision from Settings, recorded as an override; an editor is refused', async () => {
    const { h: editor } = await seeded('editor');
    const mine = await opened(editor, SEED_C);
    expect((await mine.save({ status: 'denied', statusOverride: true })).status).toBe(403);

    const { h: admin, store } = await seeded('super_admin');
    const { id, save } = await opened(admin, SEED_C);
    await save({ status: 'submitted' });
    await save({ status: 'denied' });
    // Without the override, a decision is not changed.
    expect((await save({ status: 'accepted' })).status).toBe(400);
    const set = (
      await save({ status: 'accepted', statusOverride: true, statusNote: 'Set from Settings' })
    ).item;
    expect(set.status).toBe('accepted');
    expect(set.history.at(-1)).toMatchObject({
      from: 'denied',
      to: 'accepted',
      note: 'Set from Settings',
      override: true,
    });
    expect(store.data.get('ambassador').get(id).statusOverride).toBeUndefined();
    // The override corrects a decision; it does not open any other move.
    expect((await save({ status: 'accepted', statusOverride: true })).item.history).toHaveLength(4);
    const { save: fresh } = await opened(admin, SEED_A);
    expect((await fresh({ status: 'accepted', statusOverride: true })).status).toBe(400);
  });

  it('reads a record from before these states by the membership set on its program, and writes it in the current shape on its next save', async () => {
    const { h, store } = await seeded();
    const table = store.data.get('ambassador');
    table.set(SEED_A, { ...table.get(SEED_A), membershipStatus: 'active' });
    table.set('application-old', {
      id: 'application-old',
      docType: 'application',
      programId: SEED_A,
      status: 'active',
      history: [],
      updatedAt: '2026-01-01',
    });
    table.set('application-waiting', {
      id: 'application-waiting',
      docType: 'application',
      programId: SEED_B,
      status: 'under_review',
      history: [],
      updatedAt: '2026-01-01',
    });
    const items = parse(await h.listApplications(makeRequest(), context)).items;
    expect(items.find((a) => a.id === 'application-old')).toMatchObject({
      status: 'accepted',
      lifecycle: { mode: 'profile' },
    });
    expect(items.find((a) => a.id === 'application-waiting')).toMatchObject({
      status: 'submitted',
      lifecycle: { frozen: true },
    });
    const programs = parse(await h.listPrograms(makeRequest(), context)).items;
    expect(programs.find((p) => p.id === SEED_A).membership).toMatchObject({
      state: 'active',
      needsDates: true,
    });

    const saved = parse(
      await h.patchApplication(
        makeRequest({ params: { id: 'application-old' }, body: { startDate: '2025-07-01' } }),
        context
      )
    ).item;
    expect(saved).toMatchObject({
      status: 'accepted',
      stateModel: 2,
      startDate: '2025-07-01',
      statusBefore: 'active',
    });
    expect(table.get('application-old')).toMatchObject({ status: 'accepted', stateModel: 2 });
  });

  it('refuses statusOverride on a create, and answers 409 when the record changed under a patch', async () => {
    const { h, store } = await seeded('super_admin');
    const refused = await h.createApplication(
      makeRequest({ body: { programId: SEED_C, statusOverride: true } }),
      context
    );
    expect(refused.status).toBe(400);

    const id = parse(
      await h.createApplication(
        makeRequest({ body: { programId: SEED_C } }),
        context
      )
    ).id;
    store.data.get('ambassador').get(id)._etag = 'etag-1';
    store.patchDoc.mockImplementationOnce(async () => {
      throw Object.assign(new Error('precondition failed'), { code: 412 });
    });
    const conflict = await h.patchApplication(
      makeRequest({ params: { id }, body: { status: 'preparing' } }),
      context
    );
    expect(conflict.status).toBe(409);
    expect(parse(conflict).code).toBe('CONFLICT');
    // The write carried the ETag it read.
    const [, , , options] = store.patchDoc.mock.calls.at(-1);
    expect(options).toEqual({ ifMatch: 'etag-1' });
  });

  it('keeps a privately stored file by its { container, path } reference, and serves it as a download', async () => {
    const { h } = await seeded('editor');
    const created = parse(
      await h.createApplication(
        makeRequest({
          body: {
            programId: SEED_C,
            files: [
              { name: 'agreement.pdf', path: 'ambassador/app-1/1-agreement.pdf', container: 'speakerevents', bytes: 10 },
              { name: 'no-reference-at-all' },
              { name: 'linked', url: 'https://example.com/x.pdf' },
            ],
          },
        }),
        context
      )
    ).item;
    expect(created.files).toEqual([
      {
        name: 'agreement.pdf',
        url: null,
        container: 'speakerevents',
        path: 'ambassador/app-1/1-agreement.pdf',
        bytes: 10,
        uploadedAt: null,
      },
      { name: 'linked', url: 'https://example.com/x.pdf', container: null, path: null, bytes: null, uploadedAt: null },
    ]);

    const storage = {
      readBlobForDelivery: vi.fn(async (_c, path) =>
        path === 'ambassador/app-1/1-agreement.pdf'
          ? { body: Buffer.from('%PDF'), contentType: 'application/pdf', etag: '"e1"' }
          : null
      ),
    };
    const withStorage = createAmbassadorHandlers({ guard: guardAs('editor'), store: memStore(), storage, ...fixed });
    const ok = await withStorage.downloadFile(
      makeRequest({ params: { container: 'speakerevents', blobPath: 'ambassador/app-1/1-agreement.pdf' } }),
      context
    );
    expect(ok.status).toBe(200);
    expect(ok.headers['Content-Type']).toBe('application/pdf');
    expect(ok.headers['Content-Disposition']).toBe('attachment; filename="1-agreement.pdf"');
    expect(ok.headers['Cache-Control']).toBe('private, no-store');
    expect(ok.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(ok.body.toString()).toBe('%PDF');

    for (const params of [
      { container: 'certifications', blobPath: 'ambassador/app-1/1-agreement.pdf' },
      { container: 'speakerevents', blobPath: 'events/2026/hero.png' },
      { container: 'speakerevents', blobPath: 'ambassador/../secret.pdf' },
      { container: 'speakerevents', blobPath: 'ambassador/app-1/missing.pdf' },
    ]) {
      expect((await withStorage.downloadFile(makeRequest({ params }), context)).status).toBe(404);
    }
    expect(storage.readBlobForDelivery).toHaveBeenCalledTimes(2);
    expect((await h.downloadFile(makeRequest({ params: { container: 'speakerevents', blobPath: 'ambassador/a/b.pdf' } }), context)).status).toBe(503);
  });

  it('keeps one application per program: a second is refused and names the first', async () => {
    const { h, store } = await seeded('publisher');
    const create = async (body) => {
      const res = await h.createApplication(makeRequest({ body }), context);
      return { status: res.status, ...parse(res) };
    };
    const first = await create({ programId: SEED_A });
    expect(await create({ programId: SEED_A, status: 'preparing' })).toMatchObject({
      status: 409,
      code: 'APPLICATION_EXISTS',
      applicationId: first.id,
    });
    // Two requests at one instant: neither sees the other in the list, and the create decides.
    store.queryDocs.mockImplementationOnce(async () => []);
    expect(await create({ programId: SEED_A })).toMatchObject({
      status: 409,
      applicationId: first.id,
    });
    // Another program's application cannot be moved onto it; saving its own program id is fine.
    const other = await create({ programId: SEED_B });
    const move = (id, programId) =>
      h.patchApplication(makeRequest({ params: { id }, body: { programId } }), context);
    expect((await move(other.id, SEED_A)).status).toBe(409);
    expect((await move(other.id, SEED_B)).status).toBe(200);
    // A deleted application frees the program, and its record is not overwritten.
    await h.deleteApplication(makeRequest({ params: { id: first.id } }), context);
    const next = await create({ programId: SEED_A });
    expect(next.status).toBe(200);
    expect(next.id).not.toBe(first.id);
    expect(store.data.get('ambassador').get(first.id).softDeletedAt).toBeTruthy();
  });

  it('keeps a reference to a Doc Vault file, with what the paper is, and drops one that is malformed', async () => {
    const { h } = await seeded();
    const vault = { documentId: 'doc-1', attachmentId: '0_file-1' };
    const { item } = parse(
      await h.createApplication(
        makeRequest({
          body: {
            programId: SEED_A,
            files: [
              { name: 'agreement.pdf', vault: { ...vault, extra: 1 }, documentType: 'Agreement', bytes: 9 },
              { name: 'bad', vault: { documentId: '../x', attachmentId: 'a' } },
              { name: 'bad file id', vault: { documentId: 'doc-1', attachmentId: '../x' } },
              { name: 'file id is not text', vault: { documentId: 'doc-1', attachmentId: { id: 1 } } },
              { name: 'no document', vault: { attachmentId: '0_file-1' } },
            ],
          },
        }),
        context
      )
    );
    expect(item.files).toEqual([
      {
        name: 'agreement.pdf',
        url: null,
        container: null,
        path: null,
        bytes: 9,
        uploadedAt: null,
        vault,
        documentType: 'Agreement',
      },
    ]);
  });

  it('keeps a reference to a Doc Vault text document: the document id alone', async () => {
    const { h } = await seeded();
    const files = [
      { name: 'Example letter', vault: { documentId: 'doc-1' }, documentType: 'Letter' },
      // A missing file id (absent, or null) is "no file": the reference is to the document.
      { name: 'Example notes', vault: { documentId: 'doc-2', attachmentId: null, extra: 1 } },
      // A file id that is sent but empty, or spaces, is a file id that is wrong, so the whole reference goes.
      { name: 'empty', vault: { documentId: 'doc-3', attachmentId: '' } },
      { name: 'spaces', vault: { documentId: 'doc-4', attachmentId: '  ' } },
    ];
    const made = parse(await h.createApplication(makeRequest({ body: { programId: SEED_A, files } }), context));
    expect(made.item.files.map((file) => [file.name, file.vault, file.url, file.path])).toEqual([
      ['Example letter', { documentId: 'doc-1' }, null, null],
      ['Example notes', { documentId: 'doc-2' }, null, null],
    ]);
    expect(made.item.files[0].documentType).toBe('Letter');

    // Read back from the list, and saved again as it was read, the reference is unchanged.
    const { items } = parse(await h.listApplications(makeRequest(), context));
    const read = items.find((application) => application.id === made.item.id);
    expect(read.files.map((file) => file.vault)).toEqual([{ documentId: 'doc-1' }, { documentId: 'doc-2' }]);
    const saved = parse(
      await h.patchApplication(makeRequest({ params: { id: made.item.id }, body: { files: read.files } }), context)
    );
    expect(saved.item.files.map((file) => [file.name, file.vault])).toEqual(read.files.map((file) => [file.name, file.vault]));
  });

  it('keeps a reference to a Doc Vault text document on an evidence item too', async () => {
    const { h } = await seeded();
    const made = parse(
      await h.createEvidence(
        makeRequest({
          body: {
            title: 'Example Session',
            date: '2026-03-14',
            files: [
              { name: 'Example notes', vault: { documentId: 'doc-1' } },
              { name: 'bad', vault: { documentId: 'doc-1', attachmentId: 'a/b' } },
            ],
          },
        }),
        context
      )
    );
    expect(made.item.files.map((file) => file.vault)).toEqual([{ documentId: 'doc-1' }]);
  });

  it('deletes softly and only as publisher', async () => {
    const { h, store } = await seeded();
    const id = parse(
      await h.createApplication(
        makeRequest({ body: { programId: SEED_B } }),
        context
      )
    ).id;
    expect((await h.deleteApplication(makeRequest({ params: { id } }), context)).status).toBe(403);
    const publisher = createAmbassadorHandlers({ guard: guardAs('publisher'), store, ...fixed });
    expect(
      (await publisher.deleteApplication(makeRequest({ params: { id } }), context)).status
    ).toBe(200);
    expect(store.data.get('ambassador').get(id).softDeletedAt).toBe(NOW.toISOString());
    expect(parse(await h.listApplications(makeRequest(), context)).items).toEqual([]);
  });
});

describe('evidence', () => {
  it('files only live content, whatever id the request names (review of #1890)', async () => {
    const store = memStore({
      content: [
        { id: 'live', Title: 'Reading a commit graph', Live: true, publishedAt: '2026-11-20T00:00:00.000Z' },
        { id: 'draft', Title: 'Still a draft', contentStatus: 'drafting', Live: false },
        { id: 'gone', Title: 'Removed', Live: true, softDeletedAt: '2026-11-21T00:00:00.000Z' },
      ],
    });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const result = parse(
      await h.importEvidence(
        makeRequest({ body: { sourceModule: 'content', ids: ['live', 'draft', 'gone'], programIds: [] } }),
        context
      )
    );
    expect(result.created.map((e) => e.sourceId)).toEqual(['live']);
    expect(result.missing).toEqual(['draft', 'gone']);
  });

  it('imports from speaking with a snapshot, once per source id, and reports what is missing', async () => {
    const store = memStore({
      speakerevents: [
        {
          id: 'event-1',
          eventName: 'KCDC',
          date: '2026-08-14T00:00:00.000Z',
          eventUrl: 'https://kcdc.info',
          attendance: 80,
        },
        { id: 'event-2', name: 'Meetup', date: '2026-09-01' },
      ],
    });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const first = parse(
      await h.importEvidence(
        makeRequest({ body: { sourceModule: 'speaking', ids: ['event-1', 'event-2', 'event-9'] } }),
        context
      )
    );
    expect(first.created.map((e) => e.title)).toEqual(['KCDC', 'Meetup']);
    // One id per (sourceModule, sourceId), created atomically rather than upserted.
    expect(first.created[0].id).toBe(importedEvidenceId('speaking', 'event-1'));
    expect(first.created[0].id).toMatch(/^evidence-import-[0-9a-f]{40}$/);
    expect(store.createDoc).toHaveBeenCalledTimes(2);
    expect(store.upsertDoc).not.toHaveBeenCalledWith(
      'ambassador',
      expect.objectContaining({ docType: 'evidence' })
    );
    expect(first.created[0]).toMatchObject({
      sourceModule: 'speaking',
      sourceId: 'event-1',
      date: '2026-08-14',
      snapshot: {
        title: 'KCDC',
        date: '2026-08-14',
        url: 'https://kcdc.info',
        capturedAt: NOW.toISOString(),
      },
      metrics: { attendees: 80 },
    });
    expect(first.missing).toEqual(['event-9']);

    const second = parse(
      await h.importEvidence(
        makeRequest({ body: { sourceModule: 'speaking', ids: ['event-1'] } }),
        context
      )
    );
    expect(second.created).toEqual([]);
    expect(second.existing).toHaveLength(1);

    const sources = parse(
      await h.listImportSources(makeRequest({ params: { sourceModule: 'speaking' } }), context)
    );
    expect(sources.items.map((s) => [s.id, s.imported])).toEqual([
      ['event-2', true],
      ['event-1', true],
    ]);
    expect(
      (await h.importEvidence(makeRequest({ body: { sourceModule: 'workshops', ids: ['x'] } }), context))
        .status
    ).toBe(400);
  });

  it('answers 400 for a source or reader name that every object inherits, never a 500', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const failures = { log: vi.fn(), error: vi.fn() };
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const filed = await h.importEvidence(makeRequest({ body: { sourceModule: name, ids: ['x'] } }), failures);
      expect(filed.status, name).toBe(400);
      expect(parse(filed).error, name).toMatch(/^sourceModule must be one of /);
      const listed = await h.listImportSources(makeRequest({ params: { sourceModule: name } }), failures);
      expect(listed.status, name).toBe(400);
      const pasted = await h.importEvidence(makeRequest({ body: { reader: name, text: 'a,b' } }), failures);
      expect(pasted.status, name).toBe(400);
      expect(parse(pasted).error, name).toMatch(/^reader must be one of /);
    }
    // Refused as unknown names: nothing was read, nothing was written, nothing failed.
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(failures.error).not.toHaveBeenCalled();
  });

  it('refuses more ids than one import takes, instead of importing the first of them', async () => {
    const talks = Array.from({ length: IMPORT_IDS_MAX + 1 }, (_, index) => ({
      id: `event-${index}`,
      eventName: `Example Talk ${index}`,
    }));
    const store = memStore({ speakerevents: talks });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const tooMany = await h.importEvidence(
      makeRequest({ body: { sourceModule: 'speaking', ids: talks.map((talk) => talk.id) } }),
      context
    );
    expect(tooMany.status).toBe(400);
    expect(parse(tooMany)).toEqual({ error: `ids must hold ${IMPORT_IDS_MAX} or fewer` });
    expect(store.createDoc).not.toHaveBeenCalled();

    // Exactly the most allowed is taken whole.
    const atLimit = await h.importEvidence(
      makeRequest({
        body: { sourceModule: 'speaking', ids: talks.slice(0, IMPORT_IDS_MAX).map((talk) => talk.id) },
      }),
      context
    );
    expect(atLimit.status).toBe(200);
    expect(parse(atLimit).created).toHaveLength(IMPORT_IDS_MAX);
  });

  it('files only from a source the import has a reader for: a record another Page can merely pick is not importable', async () => {
    // "workshops" stands for a kind of record a picker might offer one day. Being
    // pickable gives it no reader here, so the import and its list refuse it.
    expect(Object.hasOwn(IMPORT_READERS, 'workshops')).toBe(false);
    const store = memStore({ workshops: [{ id: 'lab-1', name: 'Example Lab' }] });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const filed = await h.importEvidence(makeRequest({ body: { sourceModule: 'workshops', ids: ['lab-1'] } }), context);
    expect(filed.status).toBe(400);
    const listed = await h.listImportSources(makeRequest({ params: { sourceModule: 'workshops' } }), context);
    expect(listed.status).toBe(400);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('does not file from the stored recordings, a real record source that can only be picked (#1984)', async () => {
    // The shared picker lists stored recordings for a form to pick from.
    // That gives the import no reader for them, so neither route here reads one.
    expect(Object.hasOwn(IMPORT_READERS, 'recordings')).toBe(false);
    const store = memStore({ recordings: [{ id: 'rec-1', title: 'Example Recording', transcript: 'Example words.' }] });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const filed = await h.importEvidence(makeRequest({ body: { sourceModule: 'recordings', ids: ['rec-1'] } }), context);
    expect(filed.status).toBe(400);
    const listed = await h.listImportSources(makeRequest({ params: { sourceModule: 'recordings' } }), context);
    expect(listed.status).toBe(400);
    expect(listed.body).not.toContain('Example');
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('refuses the two routes that take a source name when the guard hands back no caller', async () => {
    // A guard that passes and names nobody is a mistake somewhere. It must
    // not read as "a person, let through".
    const nobody = { requireRole: vi.fn(async () => ({ user: null, role: 'editor', error: null })) };
    const store = memStore({ speakerevents: [{ id: 'event-101', eventName: 'Example Talk' }] });
    const h = createAmbassadorHandlers({ guard: nobody, store, ...fixed });
    const listed = await h.listImportSources(makeRequest({ params: { sourceModule: 'speaking' } }), context);
    expect(listed.status).toBe(403);
    const filed = await h.importEvidence(
      makeRequest({ body: { sourceModule: 'speaking', ids: ['event-101'] } }),
      context
    );
    expect(filed.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  describe('an agent key and the source it names', () => {
    // An agent key is an API key an outside agent uses. The key guard lets
    // it reach these two routes when its Spotlight switch is on; this guard
    // stands in for that. The handlers then ask for the switch of the Page
    // that owns the source as well, from the key's own record.
    const keyGuard = () => ({
      requireRole: vi.fn(async () => ({ user: AGENT_USER, role: 'editor', error: null })),
    });
    const seeded = (switches) =>
      memStore({
        admin_config: [
          { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } },
        ],
        speakerevents: [{ id: 'event-101', eventName: 'Example Talk', date: '2026-08-14' }],
        certifications: [{ id: 'cert-example', name: 'Example Certification', issueDate: '2026-03-02' }],
        content: [
          { id: 'piece-1', Title: 'Example live piece', Live: true, publishedAt: '2026-11-20T00:00:00.000Z' },
        ],
      });
    const ONE_ID = { speaking: 'event-101', certifications: 'cert-example', content: 'piece-1' };
    const list = (h, sourceModule) => h.listImportSources(makeRequest({ params: { sourceModule } }), context);
    const file = (h, sourceModule) =>
      h.importEvidence(makeRequest({ body: { sourceModule, ids: [ONE_ID[sourceModule]] } }), context);

    describe('through the real key guard', () => {
      // Everything above uses a guard that always lets the key in. These go
      // through withAgentAccess itself: the route table first, on the
      // address, then the handler, on the name it was handed.
      const SECRET = generateKey();
      const LIST = 'cms/ambassador/evidence/sources';
      const IMPORT = 'cms/ambassador/evidence/import';
      /** A request carrying the key; `address` is what the key guard reads. */
      const keyRequest = ({ method, address, params = {}, body }) => ({
        ...makeRequest({ params, body }),
        method,
        url: `https://api.example.test/api/${address}`,
        headers: { get: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${SECRET}` : null) },
      });
      const listAt = (h, name, handed = name) =>
        h.listImportSources(
          keyRequest({ method: 'GET', address: `${LIST}/${name}`, params: { sourceModule: handed } }),
          context
        );
      const fileAt = (h, sourceModule) =>
        h.importEvidence(
          keyRequest({ method: 'POST', address: IMPORT, body: { sourceModule, ids: [ONE_ID[sourceModule]] } }),
          context
        );
      /** The handlers behind the real key guard, for a key whose record has these switches. */
      function behindTheGuard(switches) {
        const store = seeded(switches);
        const record = store.data.get('admin_config').get('agent_content_key:koda');
        const tableDenials = [];
        const guard = withAgentAccess(
          { requireRole: vi.fn(), requireUser: vi.fn() },
          {
            agentGuard: { authenticate: vi.fn(async () => ({ record, user: AGENT_USER, error: null })) },
            auditDenial: (entry) => tableDenials.push(entry),
            env: {},
          }
        );
        const handlerDenials = vi.fn();
        const h = createAmbassadorHandlers({ guard, store, auditDenial: handlerDenials, ...fixed });
        return { h, store, tableDenials, handlerDenials };
      }

      it('with Spotlight on and Pipeline off: talks and certifications pass both checks, live pieces pass the table and are refused by the handler', async () => {
        const { h, store, tableDenials, handlerDenials } = behindTheGuard({
          'admin.spotlight': true,
          'admin.pipeline': false,
        });
        for (const sourceModule of ['speaking', 'certifications']) {
          expect((await listAt(h, sourceModule)).status, sourceModule).toBe(200);
          expect((await fileAt(h, sourceModule)).status, sourceModule).toBe(200);
        }
        expect(tableDenials).toEqual([]);
        expect(handlerDenials).not.toHaveBeenCalled();
        store.createDoc.mockClear();

        expect((await listAt(h, 'content')).status).toBe(403);
        expect((await fileAt(h, 'content')).status).toBe(403);
        // The table let both through: it asks these routes for Spotlight only.
        expect(tableDenials).toEqual([]);
        // The handler refused both, for the Pipeline switch.
        expect(handlerDenials.mock.calls.map(([row]) => [row.method, row.reason, row.section])).toEqual([
          ['GET', 'section-off', 'admin.pipeline'],
          ['POST', 'section-off', 'admin.pipeline'],
        ]);
        expect(store.queryDocs.mock.calls.map(([container]) => container)).not.toContain('content');
        expect(store.createDoc).not.toHaveBeenCalled();
      });

      it('with both switches on: live pieces are listed and filed', async () => {
        const { h, tableDenials, handlerDenials } = behindTheGuard({
          'admin.spotlight': true,
          'admin.pipeline': true,
        });
        expect((await listAt(h, 'content')).status).toBe(200);
        expect((await fileAt(h, 'content')).status).toBe(200);
        expect(tableDenials).toEqual([]);
        expect(handlerDenials).not.toHaveBeenCalled();
      });

      it('with Spotlight off: the table refuses every source, whatever the Pipeline switch says, and the handler is never reached', async () => {
        const { h, store, tableDenials, handlerDenials } = behindTheGuard({
          'admin.spotlight': false,
          'admin.pipeline': true,
        });
        for (const sourceModule of ['speaking', 'certifications', 'content']) {
          expect((await listAt(h, sourceModule)).status, sourceModule).toBe(403);
          expect((await fileAt(h, sourceModule)).status, sourceModule).toBe(403);
        }
        expect(tableDenials).toHaveLength(6);
        for (const row of tableDenials) {
          expect(row).toMatchObject({ reason: 'section-off', section: 'admin.spotlight' });
        }
        expect(handlerDenials).not.toHaveBeenCalled();
        expect(store.queryDocs).not.toHaveBeenCalled();
        expect(store.createDoc).not.toHaveBeenCalled();
      });

      it('a name that is not a source is refused by the table, before the handler', async () => {
        const { h, store, tableDenials } = behindTheGuard({ 'admin.spotlight': true, 'admin.pipeline': true });
        for (const name of ['workshops', 'constructor', '__proto__']) {
          expect((await listAt(h, name)).status, name).toBe(403);
        }
        expect(tableDenials.map((row) => row.reason)).toEqual([
          'route-not-allowed',
          'route-not-allowed',
          'route-not-allowed',
        ]);
        expect(store.queryDocs).not.toHaveBeenCalled();
      });

      it('the handler decides on the source name it was handed, when the address says another', async () => {
        // Spotlight on, Pipeline off. The address says `speaking`; the
        // handler is handed `content`. The two are not known to differ on
        // the real host. If they ever did, the handler's check is the one
        // made on the name that is acted on.
        const { h, store, tableDenials, handlerDenials } = behindTheGuard({
          'admin.spotlight': true,
          'admin.pipeline': false,
        });
        const res = await listAt(h, 'speaking', 'content');
        expect(tableDenials).toEqual([]);
        expect(res.status).toBe(403);
        expect(handlerDenials).toHaveBeenCalledWith(
          expect.objectContaining({ reason: 'section-off', section: 'admin.pipeline' })
        );
        expect(store.queryDocs.mock.calls.map(([container]) => container)).not.toContain('content');
      });
    });

    it('lists and files talks and certifications with Spotlight alone, as it could before', async () => {
      const store = seeded({ 'admin.spotlight': true, 'admin.pipeline': false });
      const auditDenial = vi.fn();
      const h = createAmbassadorHandlers({ guard: keyGuard(), store, auditDenial, ...fixed });
      for (const sourceModule of ['speaking', 'certifications']) {
        const listed = await list(h, sourceModule);
        expect(listed.status, sourceModule).toBe(200);
        expect(parse(listed).items.map((item) => item.id), sourceModule).toEqual([ONE_ID[sourceModule]]);
        const filed = await file(h, sourceModule);
        expect(filed.status, sourceModule).toBe(200);
        expect(parse(filed).created.map((row) => row.sourceId), sourceModule).toEqual([ONE_ID[sourceModule]]);
      }
      expect(auditDenial).not.toHaveBeenCalled();
    });

    it('is refused live pieces, on the list and on the import, while the Pipeline switch is off', async () => {
      const store = seeded({ 'admin.spotlight': true, 'admin.pipeline': false });
      const auditDenial = vi.fn();
      const h = createAmbassadorHandlers({ guard: keyGuard(), store, auditDenial, ...fixed });

      const listed = await list(h, 'content');
      expect(listed.status).toBe(403);
      expect(parse(listed)).toEqual({ error: 'This key may not read that source.' });
      expect(auditDenial).toHaveBeenLastCalledWith({
        kind: 'agent-content-denial',
        agent: 'koda',
        outcome: 'denied',
        reason: 'section-off',
        surface: 'admin',
        method: 'GET',
        route: 'cms/ambassador/evidence/sources/{sourceModule}',
        section: 'admin.pipeline',
      });

      const filed = await file(h, 'content');
      expect(filed.status).toBe(403);
      expect(parse(filed)).toEqual({ error: 'This key may not read that source.' });
      expect(auditDenial).toHaveBeenLastCalledWith(
        expect.objectContaining({
          reason: 'section-off',
          section: 'admin.pipeline',
          method: 'POST',
          route: 'cms/ambassador/evidence/import',
        })
      );
      expect(auditDenial).toHaveBeenCalledTimes(2);

      // Nothing of the source was read, and nothing was filed.
      expect(store.queryDocs.mock.calls.map(([container]) => container)).not.toContain('content');
      expect(store.readDoc.mock.calls.map(([container]) => container)).not.toContain('content');
      expect(store.createDoc).not.toHaveBeenCalled();
    });

    it('lists and files live pieces once the Pipeline switch is on as well', async () => {
      const store = seeded({ 'admin.spotlight': true, 'admin.pipeline': true });
      const auditDenial = vi.fn();
      const h = createAmbassadorHandlers({ guard: keyGuard(), store, auditDenial, ...fixed });
      const listed = await list(h, 'content');
      expect(listed.status).toBe(200);
      expect(parse(listed).items.map((item) => item.id)).toEqual(['piece-1']);
      const filed = await file(h, 'content');
      expect(filed.status).toBe(200);
      expect(parse(filed).created.map((row) => row.sourceId)).toEqual(['piece-1']);
      expect(auditDenial).not.toHaveBeenCalled();
    });

    it('is refused every source when its own record cannot be found', async () => {
      const store = memStore({ speakerevents: [{ id: 'event-101', eventName: 'Example Talk' }] });
      const h = createAmbassadorHandlers({ guard: keyGuard(), store, ...fixed });
      for (const sourceModule of ['speaking', 'certifications', 'content']) {
        expect((await list(h, sourceModule)).status, sourceModule).toBe(403);
        expect((await file(h, sourceModule)).status, sourceModule).toBe(403);
      }
      expect(store.createDoc).not.toHaveBeenCalled();
    });

    it('can still paste a file of rows with Spotlight alone: a pasted file names no source Page', async () => {
      const store = seeded({ 'admin.spotlight': true, 'admin.pipeline': false });
      const h = createAmbassadorHandlers({ guard: keyGuard(), store, ...fixed });
      const pasted = await h.importEvidence(
        makeRequest({
          body: {
            reader: CLASS_READER,
            text: 'MTM Class ID,Course Name,Start Date\n9001,Example Course,2026-05-04',
          },
        }),
        context
      );
      expect(pasted.status).toBe(200);
      expect(parse(pasted).created).toHaveLength(1);
    });
  });

  it('two imports racing for one source document leave one row, and a UUID-era row is still recognised', async () => {
    const store = memStore({
      speakerevents: [
        { id: 'event-1', eventName: 'KCDC', date: '2026-08-14' },
        { id: 'event-2', name: 'Meetup', date: '2026-09-01' },
      ],
      ambassador: [
        {
          id: 'evidence-legacy-uuid',
          docType: 'evidence',
          title: 'Meetup (imported last year)',
          date: '2026-09-01',
          sourceModule: 'speaking',
          sourceId: 'event-2',
        },
      ],
    });
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const first = parse(
      await h.importEvidence(
        makeRequest({ body: { sourceModule: 'speaking', ids: ['event-1', 'event-2'] } }),
        context
      )
    );
    const id = importedEvidenceId('speaking', 'event-1');
    expect(first.created.map((e) => e.id)).toEqual([id]);
    expect(first.existing).toEqual(['evidence-legacy-uuid']);

    // The owner edits the imported row, then a second import whose pre-check
    // read the list before the first landed (stale: no evidence) races in.
    // The edit is to the row's own notes: its title is the record's
    // (live-source.js), so a title sent here would not be saved.
    await h.patchEvidence(
      makeRequest({ params: { id }, body: { notes: 'my own note' } }),
      context
    );
    const listEvidence = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementationOnce(async (name, query, params) =>
      params?.some((p) => p.value === 'evidence') ? [] : listEvidence(name, query, params)
    );
    const second = parse(
      await h.importEvidence(
        makeRequest({ body: { sourceModule: 'speaking', ids: ['event-1'] } }),
        context
      )
    );
    expect(second.created).toEqual([]);
    expect(second.existing).toEqual([id]);
    expect(store.createDoc).toHaveBeenCalledTimes(2);
    expect(store.data.get('ambassador').get(id).notes).toBe('my own note');
    expect([...store.data.get('ambassador').values()].filter((e) => e.sourceId === 'event-1'))
      .toHaveLength(1);
  });

  it('refuses a CSV over the character limit with a 413 that names it, never a clipped import', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const header = 'MTM Class ID,Course,Start Date\n';
    const text = header + 'x'.repeat(CSV_IMPORT_MAX_CHARS + 1 - header.length);
    const res = await h.importEvidence(
      makeRequest({ body: { reader: CLASS_READER, text } }),
      context
    );
    expect(res.status).toBe(413);
    expect(parse(res)).toEqual({
      error: 'text is 1,000,001 characters; the limit is 1,000,000. Split the export and import each part.',
      limit: 1_000_000,
    });
    expect(store.createDoc).not.toHaveBeenCalled();
    // Exactly at the limit is taken.
    const atLimit = header + 'y'.repeat(CSV_IMPORT_MAX_CHARS - header.length);
    expect(
      (await h.importEvidence(makeRequest({ body: { reader: CLASS_READER, text: atLimit } }), context))
        .status
    ).toBe(200);
  });

  it('imports delivered classes from a pasted Metrics That Matter CSV, once per class id, skipping rows without one', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    const text = [
      'MTM Class ID,Course,Learning Method,Instructor,Start Date,End Date,Location,Students',
      '1001,"AZ-104: Microsoft Azure Administrator",Virtual ILT,J. Doe,3/2/2026,3/5/2026,Remote,14',
      '1002,"SC-900, Security Fundamentals",ILT,J. Doe,2026-04-10,2026-04-10,Chicago,',
      ',,ILT,J. Doe,2026-05-01,,,',
      ',"AZ-900: Azure Fundamentals",ILT,J. Doe,2026-05-02,2026-05-02,Remote,9',
      '1003,"AZ-900: Azure Fundamentals",ILT,J. Doe,,,,',
    ].join('\r\n');
    const first = parse(
      await h.importEvidence(
        makeRequest({
          body: { reader: CLASS_READER, text, programIds: [PARENT.id] },
        }),
        context
      )
    );
    expect(first.created.map((e) => [e.title, e.date, e.sourceId])).toEqual([
      ['AZ-104: Microsoft Azure Administrator', '2026-03-02', 'mct-class:1001'],
      ['SC-900, Security Fundamentals', '2026-04-10', 'mct-class:1002'],
    ]);
    expect(first.created[0]).toMatchObject({
      sourceModule: 'manual',
      programIds: [PARENT.id],
      tags: [CLASS_READER],
      metrics: { attendees: 14 },
      description:
        'MCT class delivered: Virtual ILT · Instructor J. Doe · 2026-03-02 to 2026-03-05 · Remote',
      snapshot: { title: 'AZ-104: Microsoft Azure Administrator', date: '2026-03-02', url: null },
    });
    expect(first.created[1].metrics.attendees).toBeNull();
    expect(first.created[0].id).toBe(importedEvidenceId('manual', 'mct-class:1001'));
    // Two rows without a class id (one of them a full class) and one without a date.
    expect(first.skipped).toBe(3);
    expect(first.skippedReasons).toEqual({ 'missing-class-id': 2, 'missing-course-or-date': 1 });

    const again = parse(
      await h.importEvidence(makeRequest({ body: { reader: CLASS_READER, text } }), context)
    );
    expect(again.created).toEqual([]);
    expect(again.existing).toEqual([
      importedEvidenceId('manual', 'mct-class:1001'),
      importedEvidenceId('manual', 'mct-class:1002'),
    ]);

    expect(
      (await h.importEvidence(makeRequest({ body: { reader: 'nope', text } }), context)).status
    ).toBe(400);
    expect(
      (await h.importEvidence(makeRequest({ body: { reader: CLASS_READER, text: '' } }), context))
        .status
    ).toBe(400);
  });

  it('lists with filters and computes readiness over the container', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    await h.listPrograms(makeRequest(), context);
    await h.createEvidence(
      makeRequest({ body: { title: 'Talk', date: '2026-05-01', sourceModule: 'speaking' } }),
      context
    );
    await h.createEvidence(
      makeRequest({
        body: {
          title: 'Cert',
          date: '2026-06-01',
          sourceModule: 'certifications',
          verificationStatus: 'verified',
          programIds: [PARENT.id],
        },
      }),
      context
    );

    expect(
      parse(
        await h.listEvidence(makeRequest({ query: { sourceModule: 'speaking' } }), context)
      ).items.map((e) => e.title)
    ).toEqual(['Talk']);
    expect(
      parse(
        await h.listEvidence(makeRequest({ query: { verificationStatus: 'verified' } }), context)
      ).items
    ).toHaveLength(1);
    expect(
      parse(
        await h.listEvidence(
          makeRequest({ query: { programId: SEED_A } }),
          context
        )
      ).items.map((e) => e.title)
    ).toEqual(['Talk']);

    const res = parse(
      await h.readiness(
        makeRequest({ params: { programId: PARENT.id }, query: { period: '2026' } }),
        context
      )
    );
    expect(res.readiness.requirements.find((r) => r.id === 'cert')).toMatchObject({
      count: 1,
      met: true,
    });
    expect(res.readiness.explanation).toMatch(/Acceptance is decided by the program/);
    expect(
      (await h.readiness(makeRequest({ params: { programId: 'nope' } }), context)).status
    ).toBe(404);

    // No period: the twelve months ending on the handler's own today. `all`: every date.
    const byDefault = parse(
      await h.readiness(makeRequest({ params: { programId: PARENT.id } }), context)
    ).readiness;
    expect(byDefault.period).toEqual({ start: '2025-10-03', end: '2026-10-03', default: true });
    expect(byDefault.verifiedScore).toEqual(expect.any(Number));
    expect(byDefault.unfiled).toEqual([]);
    const everyDate = parse(
      await h.readiness(
        makeRequest({ params: { programId: PARENT.id }, query: { period: 'all' } }),
        context
      )
    ).readiness;
    expect(everyDate.period).toBeNull();
    expect(everyDate.explanation).toContain('with no date bound');
  });
});

describe('additional programs (owner request 2026-10-05): the seeded child under its parent', () => {
  const CHILD_ID = CHILD.id;
  const PARENT_ID = PARENT.id;

  async function seeded(role = 'super_admin') {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs(role), store, ...fixed });
    await h.listPrograms(makeRequest(), context);
    return { store, h };
  }

  it('seeds the child additional to its parent, with the role requirements as questions', () => {
    const rl = DEFAULT_PROGRAMS.find((p) => p.id === CHILD_ID);
    expect(rl.parentProgramId).toBe(PARENT_ID);
    expect(DEFAULT_PROGRAMS.find((p) => p.id === PARENT_ID).parentProgramId).toBeUndefined();
    const sections = rl.applicationQuestions.map((q) => q.section);
    expect(sections.filter((s, i) => sections.indexOf(s) === i)).toEqual([
      'Your information',
      'Supporting evidence',
      'Additional information',
    ]);
    expect(rl.applicationQuestions.find((q) => q.id === 'cl-summit')).toMatchObject({
      kind: 'choice',
      options: ['Yes', 'No', 'Maybe'],
    });
    // One level only, in the seeds as in the validator below.
    for (const program of DEFAULT_PROGRAMS) {
      if (!program.parentProgramId) continue;
      const parent = DEFAULT_PROGRAMS.find((p) => p.id === program.parentProgramId);
      expect(parent, program.id).toBeDefined();
      expect(parent.parentProgramId).toBeUndefined();
    }
  });

  /** The parent's own application, taken to Accepted; answers its id. */
  async function acceptParent(h) {
    const { id } = parse(await h.createApplication(makeRequest({ body: { programId: PARENT_ID } }), context));
    const save = (body) => h.patchApplication(makeRequest({ params: { id }, body }), context);
    await save({ status: 'submitted' });
    await save({ status: 'accepted', startDate: '2026-01-01', expirationDate: '2027-12-31' });
    return id;
  }

  it('programGate: shut without a parent or while the parent is not Active, open when it is', () => {
    const child = { id: CHILD_ID, parentProgramId: PARENT_ID };
    expect(programGate({ id: PARENT_ID }, null)).toEqual({ gated: false, unlocked: true, parent: null });
    expect(programGate(child, null)).toEqual({
      gated: true,
      unlocked: false,
      parent: { id: PARENT_ID, name: null, membershipStatus: 'none' },
    });
    expect(programGate(child, { id: PARENT_ID, name: 'Parent', membershipStatus: 'expired' })).toMatchObject(
      { gated: true, unlocked: false, parent: { name: 'Parent', membershipStatus: 'expired' } }
    );
    // Renewal due is still held.
    expect(
      programGate(child, { id: PARENT_ID, name: 'Parent', membershipStatus: 'renewal_due' }).unlocked
    ).toBe(true);
    expect(programGate(child, { id: PARENT_ID, name: 'Parent', membershipStatus: 'active' }).unlocked).toBe(
      true
    );
    expect(UNLOCKING_MEMBERSHIPS).toEqual(['active', 'renewal_due']);
  });

  it('refuses an application to the child until the parent membership is Active, then takes it', async () => {
    const { h } = await seeded();
    const refused = await h.createApplication(makeRequest({ body: { programId: CHILD_ID } }), context);
    expect(refused.status).toBe(409);
    expect(parse(refused)).toMatchObject({ code: 'PARENT_NOT_ACTIVE', parentProgramId: PARENT_ID });
    expect(parse(refused).error).toContain(`additional to ${PARENT.name}`);
    expect(parse(refused).error).toMatch(/set to Accepted/);

    // The Settings row's "Application state" starts an application the same way: refused too.
    const fromSettings = await h.createApplication(
      makeRequest({ body: { programId: CHILD_ID, status: 'preparing' } }),
      context
    );
    expect(fromSettings.status).toBe(409);

    // A membership is not set by hand: the name is taken and dropped, and the child stays locked.
    await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { membershipStatus: 'active', order: 1 } }),
      context
    );
    expect(
      (await h.createApplication(makeRequest({ body: { programId: CHILD_ID } }), context)).status
    ).toBe(409);
    // It is held once the parent's own application is Accepted.
    const parentApplication = await acceptParent(h);
    const taken = await h.createApplication(makeRequest({ body: { programId: CHILD_ID } }), context);
    expect(taken.status).toBe(200);
    expect(parse(taken).item.programId).toBe(CHILD_ID);

    // Moving an existing application onto a locked child is refused the same way.
    // An end date that has passed with nothing new submitted reads as Expired: locked again.
    await h.patchApplication(
      makeRequest({ params: { id: parentApplication }, body: { expirationDate: '2026-10-01' } }),
      context
    );
    const other = parse(
      await h.createApplication(makeRequest({ body: { programId: SEED_A } }), context)
    );
    const moved = await h.patchApplication(
      makeRequest({ params: { id: other.id }, body: { programId: CHILD_ID } }),
      context
    );
    expect(moved.status).toBe(409);
  });

  it('readiness counts evidence filed under the parent for the child and reports the gate', async () => {
    const { h, store } = await seeded();
    const evidence = (id, programIds, extra = {}) => ({
      id,
      docType: 'evidence',
      title: id,
      date: '2026-09-01',
      sourceModule: 'manual',
      programIds,
      ...extra,
    });
    // Rows entered by hand count once they are filed under a requirement, so
    // each row here names one: `mentoring` is the child's, `teaching` the parent's.
    const file = (id, programIds, requirementId) =>
      store.data.get('ambassador').set(id, evidence(id, programIds, { requirementId }));
    file('e-parent', [PARENT_ID], 'mentoring');
    file('e-child', [CHILD_ID], 'mentoring');
    file('e-other', [SEED_A], 'mentoring');
    file('e-any', [], 'mentoring');
    file('t-parent', [PARENT_ID], 'teaching');
    file('t-child', [CHILD_ID], 'teaching');
    file('t-any', [], 'teaching');

    const locked = parse(await h.readiness(makeRequest({ params: { programId: CHILD_ID } }), context));
    const mentoring = locked.readiness.requirements.find((r) => r.id === 'mentoring');
    expect(mentoring.items.map((i) => i.id).sort()).toEqual(['e-any', 'e-child', 'e-parent']);
    expect(locked.readiness.gate).toEqual({
      gated: true,
      unlocked: false,
      parent: { id: PARENT_ID, name: PARENT.name, membershipStatus: 'none' },
    });

    await acceptParent(h);
    const open = parse(await h.readiness(makeRequest({ params: { programId: CHILD_ID } }), context));
    expect(open.readiness.gate.unlocked).toBe(true);
    // The parent's own readiness is ungated and does not read the child's evidence.
    const parent = parse(await h.readiness(makeRequest({ params: { programId: PARENT_ID } }), context));
    expect(parent.readiness.gate).toEqual({ gated: false, unlocked: true, parent: null });
    const teaching = parent.readiness.requirements.find((r) => r.id === 'teaching');
    expect(teaching.items.map((i) => i.id).sort()).toEqual(['t-any', 't-parent']);
  });

  it('a program parent must exist, be another program, and have no parent of its own; empty clears', async () => {
    const { h, store } = await seeded();
    const patch = (id, body) => h.patchProgram(makeRequest({ params: { id }, body }), context);
    expect(parse(await patch(PARENT_ID, { parentProgramId: 'program-nope' }))).toEqual({
      error: 'Unknown parentProgramId program-nope',
    });
    expect(parse(await patch(PARENT_ID, { parentProgramId: PARENT_ID })).error).toMatch(/to itself/);
    // Two levels: the parent under the child, which is already under the parent.
    expect(parse(await patch(PARENT_ID, { parentProgramId: CHILD_ID })).error).toMatch(/one level only/);
    expect(store.data.get('ambassador').get(PARENT_ID).parentProgramId).toBeUndefined();

    const cleared = await patch(CHILD_ID, { parentProgramId: '' });
    expect(cleared.status).toBe(200);
    expect(store.data.get('ambassador').get(CHILD_ID).parentProgramId).toBeNull();

    const created = await h.createProgram(
      makeRequest({ body: { name: 'Example Mentor', parentProgramId: PARENT_ID } }),
      context
    );
    expect(created.status).toBe(200);
    expect(parse(created).item.parentProgramId).toBe(PARENT_ID);
    expect(
      parse(
        await h.createProgram(
          makeRequest({ body: { name: 'Nested', parentProgramId: parse(created).id } }),
          context
        )
      ).error
    ).toMatch(/one level only/);
  });

  it('refuses a parent when the child is a seed not yet stored, or stored without its parent (#883 review)', async () => {
    const stamp = NOW.toISOString();
    const base = { docType: 'program', enabled: true, seeded: true, createdAt: stamp, updatedAt: stamp };
    // A catalogue stored before the child seed existed: it is inserted on the next read.
    const withoutRl = DEFAULT_PROGRAMS.filter((p) => p.id !== CHILD_ID).map((p, i) => ({ ...p, ...base, order: i + 1 }));
    let store = memStore({ ambassador: withoutRl });
    let h = createAmbassadorHandlers({ guard: guardAs('super_admin'), store, ...fixed });
    let res = await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { parentProgramId: SEED_A } }),
      context
    );
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(new RegExp(`${CHILD.name} is already additional`));
    // A stored child from before it had a parent: backfilled on the same read.
    const rlSeed = DEFAULT_PROGRAMS.find((p) => p.id === CHILD_ID);
    const storedRl = { ...rlSeed, ...base, order: 11 };
    delete storedRl.parentProgramId;
    store = memStore({ ambassador: [...withoutRl, storedRl] });
    h = createAmbassadorHandlers({ guard: guardAs('super_admin'), store, ...fixed });
    res = await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { parentProgramId: SEED_A } }),
      context
    );
    expect(res.status).toBe(400);
    // The backfilled child is named, so its own parent was put back.
    expect(parse(res).error).toContain(CHILD.name);
    expect(store.data.get('ambassador').get(PARENT_ID).parentProgramId).toBeUndefined();
  });

  it('backfills parentProgramId onto a stored child from before it was additional', () => {
    const seed = DEFAULT_PROGRAMS.find((p) => p.id === CHILD_ID);
    const stored = { ...seed, seeded: true, seedRevision: currentSeedRevision(CHILD_ID) };
    const whole = { ...stored };
    delete stored.parentProgramId;
    expect(seedBackfillFor(stored, seed)).toEqual({ parentProgramId: PARENT_ID });
    expect(seedBackfillFor(whole, seed)).toBeNull();
    expect(seedBackfillFor({ ...stored, parentProgramId: 'program-other' }, seed)).toBeNull();
    // An explicit clear (null) is the owner's edit, not a gap: never refilled.
    expect(seedBackfillFor({ ...stored, parentProgramId: null }, seed)).toBeNull();
  });

  it('a cleared parent stays cleared on the next catalogue read (#881 review)', async () => {
    const { h, store } = await seeded();
    const cleared = await h.patchProgram(
      makeRequest({ params: { id: CHILD_ID }, body: { parentProgramId: '' } }),
      context
    );
    expect(cleared.status).toBe(200);
    const listed = parse(await h.listPrograms(makeRequest(), context)).items;
    expect(listed.find((p) => p.id === CHILD_ID).parentProgramId).toBeNull();
    expect(store.data.get('ambassador').get(CHILD_ID).parentProgramId).toBeNull();
  });

  it('refuses a parent on a program that already has children (#881 review)', async () => {
    const { h, store } = await seeded();
    // The child is under the parent, so the parent cannot go under another seed.
    const res = await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { parentProgramId: SEED_A } }),
      context
    );
    expect(res.status).toBe(400);
    expect(parse(res).error).toBe(
      `${CHILDREN.map((p) => p.name).join(', ')} is already additional to this program; one level only`
    );
    expect(store.data.get('ambassador').get(PARENT_ID).parentProgramId).toBeUndefined();
    const detach = (id) =>
      h.patchProgram(makeRequest({ params: { id }, body: { parentProgramId: null } }), context);
    // With one child left, it is still refused, and the sentence names that one.
    const [last, ...others] = CHILDREN;
    for (const { id } of others) await detach(id);
    const stillRefused = await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { parentProgramId: SEED_A } }),
      context
    );
    expect(stillRefused.status).toBe(400);
    expect(parse(stillRefused).error).toBe(
      `${last.name} is already additional to this program; one level only`
    );
    // Once every child is detached, the same move is allowed.
    await detach(last.id);
    const moved = await h.patchProgram(
      makeRequest({ params: { id: PARENT_ID }, body: { parentProgramId: SEED_A } }),
      context
    );
    expect(moved.status).toBe(200);
  });
});

describe('membership upkeep, and a seed with a waitlist (2026-10-11)', () => {
  const QUARTERLY_ID = QUARTERLY.id;
  const seed = QUARTERLY;
  // The first step of the history records what #873 seeded; the stamp is the last.
  const old = SUPERSEDED_SEED_VALUES[QUARTERLY_ID].revisions[0].fields;
  const revision = currentSeedRevision(QUARTERLY_ID);
  /** The quarterly seed's row as #873 stored it: the first seed, before upkeep existed. */
  const storedFirstSeed = () => {
    const row = { ...seed, ...old, seeded: true, membershipStatus: 'active' };
    delete row.upkeep;
    return row;
  };

  it('seeds the quarterly upkeep rule from the program’s own check-in', () => {
    expect(seed.upkeep).toEqual({
      period: 'quarter',
      minCount: 2,
      evidenceTypes: [],
      note: expect.stringMatching(/contribution tracker, on that quarter’s tab/),
    });
    expect(seed.renewalCadence).toBe('quarterly');
    // The criteria are the page's tiers since 2026-10-20; the check-in's
    // focus stays as the recommended activities.
    expect(seed.criteria).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Content Creator: 2\+ pieces of content per quarter/),
        expect.stringMatching(/^Community Ambassador: 2\+ reviews or helpful posts a quarter/),
      ])
    );
    expect(seed.recommendedActivities).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/G2, Capterra or TrustRadius/),
        expect.stringMatching(/Merge Conflicts, Dev AI Use or Commit Graph/),
      ])
    );
    expect(seed.requirements).toEqual([
      expect.objectContaining({ id: 'quarterly-content', minCount: 2, evidenceTypes: [] }),
    ]);
  });

  it('seeds a program from its program page, waitlist and all', () => {
    const waitlisted = WAITLISTED;
    expect(waitlisted.provider).toBe('AWS');
    // The program's name and application page, exactly as published.
    expect(digestOf(waitlisted.name)).toBe('253c493ffe28333b04275b533c2c20ce9da617e138e0cb93e5cbfcf44aa500d9');
    expect(digestOf(waitlisted.applicationUrl)).toBe(
      '80d3fef77634c284abadc4ca1c6adf9012780f11c550d89532080e50e2bb5b07'
    );
    expect(waitlisted.applicationWindow.note).toMatch(/waitlist on builder\.aws\.com/);
    expect(waitlisted.applicationQuestions).toBeUndefined();
  });

  // The repository is public; a program's tracker is often private to its members.
  it('seeds no contribution tracker, and no shared-document link anywhere', () => {
    for (const program of DEFAULT_PROGRAMS) expect(program.contributionTrackerUrl).toBeUndefined();
    const source = readFileSync(new URL('./ambassador/programs.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/docs\.google\.com|spreadsheets|sharepoint\.com/i);
  });

  it('brings a never-edited first quarterly seed up to date, upkeep included, in one patch Cosmos takes', () => {
    const patch = seedBackfillFor(storedFirstSeed(), seed);
    const fields = Object.keys(old);
    expect(Object.keys(patch).sort()).toEqual([...fields, 'seedRevision', 'upkeep'].sort());
    expect(patch.seedRevision).toBe(revision);
    for (const field of fields) expect(patch[field]).toEqual(seed[field]);
    expect(patch.upkeep).toEqual(seed.upkeep);
    // The writer adds updatedAt to the patch; Cosmos takes at most this many operations.
    expect(Object.keys(patch).length + 1).toBeLessThanOrEqual(MAX_PATCH_OPERATIONS);
  });

  it('keeps every field the owner edited, and matches regardless of key order', () => {
    const stored = {
      ...storedFirstSeed(),
      description: 'My own words.',
      requirements: old.requirements.map((r) => Object.fromEntries(Object.entries(r).reverse())),
    };
    const patch = seedBackfillFor(stored, seed);
    expect(patch.description).toBeUndefined();
    expect(patch.requirements).toEqual(seed.requirements);
    expect(patch.criteria).toEqual(seed.criteria);
    // Membership is the owner's fact and never part of a backfill.
    expect(patch.membershipStatus).toBeUndefined();
  });

  it('leaves a current quarterly seed alone, and never refills a cleared upkeep', () => {
    const current = { ...seed, seeded: true, seedRevision: revision };
    expect(seedBackfillFor(current, seed)).toBeNull();
    expect(seedBackfillFor({ ...current, upkeep: null }, seed)).toBeNull();
  });

  // CodeRabbit on #1077: the correction runs once. An owner who later sets a
  // field back to the first seed's value meant it, and keeps it.
  it('corrects once: after the stamp, a deliberate return to an old value stays', () => {
    const corrected = { ...storedFirstSeed(), ...seedBackfillFor(storedFirstSeed(), seed) };
    expect(corrected.seedRevision).toBe(revision);
    const restored = { ...corrected, renewalCadence: old.renewalCadence };
    expect(seedBackfillFor(restored, seed)).toBeNull();
    // A row whose every superseded field was edited still takes the stamp, once.
    const edited = { ...storedFirstSeed(), upkeep: seed.upkeep };
    for (const field of Object.keys(old)) edited[field] = `mine: ${field}`;
    expect(seedBackfillFor(edited, seed)).toEqual({ seedRevision: revision });
  });

  it('stamps a freshly seeded quarterly program at the current revision', async () => {
    const store = memStore();
    const h = createAmbassadorHandlers({ guard: guardAs('editor'), store, ...fixed });
    await h.listPrograms(makeRequest(), context);
    expect(store.data.get('ambassador').get(QUARTERLY_ID).seedRevision).toBe(revision);
    // The two seeds with a `reach` requirement (revision 4, product feedback on top of
    // #1543 and #1302; revision 4, #1313 on top of #1302 and the 2026-10-20 rules) carry
    // stamps of their own; a seed with no history carries none.
    expect(store.data.get('ambassador').get(NOMINATED.id).seedRevision).toBe(4);
    expect(store.data.get('ambassador').get(FOUR_TRACKS.id).seedRevision).toBe(4);
    expect(SUPERSEDED_SEED_VALUES[PARENT.id]).toBeUndefined();
    expect(store.data.get('ambassador').get(PARENT.id).seedRevision).toBeUndefined();
  });

  // #1302, #1313: a stored seed with a `reach` requirement whose requirements
  // are still the previous revision's takes the current list — `manual` under
  // `reach`, and `manual` back on the four-track seed's `labs` — in one patch,
  // stamped at the seed's current revision (the nominated seed's is 4 since
  // product feedback was added); the edited case is proven on the first
  // seed earlier in this file.
  it.each([
    ['nominated', NOMINATED.id, 2, 4],
    ['four-track', FOUR_TRACKS.id, 4, 4],
  ])('replaces an unedited requirements list on the %s seed with revision %i', (_label, id, rev, target) => {
    const current = DEFAULT_PROGRAMS.find((p) => p.id === id);
    const step = SUPERSEDED_SEED_VALUES[id].revisions.find((s) => s.revision === rev);
    expect(Object.keys(step.fields)).toEqual(['requirements']);
    const stored = { ...current, ...step.fields, seeded: true, seedRevision: rev - 1 };
    const patch = seedBackfillFor(stored, current);
    expect(patch).toEqual({ requirements: current.requirements, seedRevision: target });
    expect(patch.requirements).not.toEqual(step.fields.requirements);
    expect(patch.requirements.find((r) => r.id === 'reach').evidenceTypes).toContain('manual');
    expect(seedBackfillFor({ ...stored, ...patch }, current)).toBeNull();
  });

  // #1313: the audience rows are manual evidence that name the program's `reach`.
  // `community` and `labs` also accept `manual` (the owner files hands-on
  // material and Discord help by hand), and two audience months must meet
  // neither; a hand-filed manual row that names no requirement counts where it
  // always did.
  describe('a row that names a requirement', () => {
    const fourTracks = FOUR_TRACKS;
    const audience = {
      id: 'e-audience',
      title: 'Audience, September 2026',
      date: '2026-09-30',
      sourceModule: 'manual',
      programIds: [FOUR_TRACKS.id],
      requirementId: 'reach',
    };
    const countsOf = (rows) =>
      Object.fromEntries(
        computeReadiness(fourTracks, rows, { today: '2026-10-03' }).requirements.map((r) => [r.id, r])
      );

    it('restores manual on the four-track seed’s labs through revision 4, keeping revision 3’s list for the compare', () => {
      const types = Object.fromEntries(fourTracks.requirements.map((r) => [r.id, r.evidenceTypes]));
      expect(types.labs).toEqual(['labs', 'manual']);
      expect(types.community).toEqual(['manual', 'speaking']);
      expect(types.reach).toEqual(['manual']);
      const step = SUPERSEDED_SEED_VALUES[FOUR_TRACKS.id].revisions.at(-1);
      expect(step.revision).toBe(4);
      expect(step.fields.requirements.find((r) => r.id === 'labs').evidenceTypes).toEqual(['labs']);
    });

    it('counts toward that requirement only: two audience months meet reach and neither community nor labs', () => {
      const byId = countsOf([audience, { ...audience, id: 'e-audience-2', date: '2026-08-31' }]);
      expect(byId.reach).toMatchObject({ count: 2, met: true });
      expect(byId.community).toMatchObject({ count: 0, met: false });
      expect(byId.labs).toMatchObject({ count: 0, met: false });
    });

    it('is needed for a row entered by hand: with no requirement named it counts toward none and is listed as unfiled', () => {
      const { requirementId: _named, ...hand } = audience;
      const answer = computeReadiness(fourTracks, [hand, { ...hand, id: 'e-hand-2' }], {
        today: '2026-10-03',
      });
      for (const row of answer.requirements) expect(row.count, row.id).toBe(0);
      expect(answer.unfiled).toEqual([
        { id: 'e-audience', title: hand.title, date: hand.date, reason: 'none' },
        { id: 'e-hand-2', title: hand.title, date: hand.date, reason: 'none' },
      ]);
      expect(answer.unfiledMore).toBe(0);
      expect(answer.explanation).toContain(
        '2 items entered by hand are not filed under a requirement of this program and count toward none yet.'
      );
    });

    it('does not read a manual row an import made as entered by hand: with a sourceId and no requirement it still counts and is not unfiled', () => {
      const { requirementId: _named, ...hand } = audience;
      const imported = { ...hand, id: 'e-imported', sourceId: 'example-file:row-1' };
      const answer = computeReadiness(fourTracks, [imported], { today: '2026-10-03' });
      const byId = Object.fromEntries(answer.requirements.map((r) => [r.id, r.count]));
      // Every requirement that accepts the manual source, as before the rule.
      expect(byId).toMatchObject({ reach: 1, community: 1, labs: 1, content: 0 });
      expect(answer.unfiled).toEqual([]);
      expect(answer.explanation).not.toContain('are not filed');
      expect(isHandEntered(imported)).toBe(false);
      // No sourceId, in each way a stored row can say so, is entered by hand.
      for (const sourceId of [null, undefined, '']) {
        expect(isHandEntered({ ...hand, sourceId }), String(sourceId)).toBe(true);
        expect(isUnfiled({ ...hand, sourceId })).toBe(true);
      }
      expect(isHandEntered({ sourceModule: 'speaking' })).toBe(false);
    });

    it('keeps counting the rows the pasted-file class import makes, which are manual and name no requirement', () => {
      const { items } = CSV_READERS[CLASS_READER].toEvidence(
        'Class ID,Course,Start Date\nC-1,Example Course,2026-09-01\n'
      );
      expect(items, 'the class reader made one row from the example line').toHaveLength(1);
      const [item] = items;
      const row = { id: 'e-class', sourceModule: CSV_READERS[CLASS_READER].sourceModule, programIds: [], ...item };
      expect(row.sourceModule).toBe('manual');
      expect(row.sourceId).toBeTruthy();
      expect(row.requirementId ?? null).toBeNull();
      const answer = computeReadiness(fourTracks, [row], { today: '2026-10-03' });
      expect(answer.requirements.find((r) => r.id === 'community').count).toBe(1);
      expect(answer.unfiled).toEqual([]);
    });

    describe('nothing entered by hand is silently dropped', () => {
      const { requirementId: _named, ...hand } = audience;
      const at = (id, date, requirementId) => ({ ...hand, id, date, ...(requirementId === undefined ? {} : { requirementId }) });
      const answerFor = (rows, program = fourTracks) => computeReadiness(program, rows, { today: '2026-10-03' });

      it('lists a row filed under a requirement the program does not have, or one that does not take it, as unknown', () => {
        const answer = answerFor([
          at('no-such', '2026-09-03', 'no-such-requirement'),
          at('wrong-kind', '2026-09-02', 'content'),
          at('filed', '2026-09-01', 'reach'),
        ]);
        for (const row of answer.requirements) expect(row.count, row.id).toBe(row.id === 'reach' ? 1 : 0);
        expect(answer.unfiled).toEqual([
          { id: 'no-such', title: hand.title, date: '2026-09-03', reason: 'unknown' },
          { id: 'wrong-kind', title: hand.title, date: '2026-09-02', reason: 'unknown' },
        ]);
        expect(answer.explanation).toContain('2 items entered by hand are not filed under a requirement of this program');
        expect(unfiledReason(at('x', '2026-09-01', 'reach'), fourTracks.requirements)).toBeNull();
      });

      it('reads a requirementId of only spaces as none, and one with spaces around it as the name', () => {
        const answer = answerFor([at('spaces', '2026-09-02', '   '), at('padded', '2026-09-01', ' reach ')]);
        expect(answer.unfiled).toEqual([{ id: 'spaces', title: hand.title, date: '2026-09-02', reason: 'none' }]);
        expect(answer.requirements.find((r) => r.id === 'reach').count).toBe(1);
        expect(isUnfiled(at('spaces', '2026-09-02', '   '))).toBe(true);
      });

      it('lists the newest hundred, newest first, and counts the rest, with the full total in the explanation', () => {
        const day = (n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
        const rows = Array.from({ length: UNFILED_MAX + 7 }, (_, n) => at(`h-${String(n).padStart(3, '0')}`, day(n)));
        const answer = answerFor(rows);
        expect(answer.unfiled).toHaveLength(UNFILED_MAX);
        expect(answer.unfiledMore).toBe(7);
        expect(answer.unfiled[0]).toMatchObject({ id: 'h-106', date: day(106) });
        expect(answer.unfiled.at(-1)).toMatchObject({ id: 'h-007', date: day(7) });
        expect(answer.explanation).toContain(`${UNFILED_MAX + 7} items entered by hand are not filed`);
        // Only the four named things and the word: no other text of the row.
        expect(Object.keys(answer.unfiled[0])).toEqual(['id', 'title', 'date', 'reason']);
      });

      it('lists nothing on a program with no requirement that could take a row entered by hand', () => {
        const talksOnly = {
          id: 'program-example',
          requirements: [{ id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1, weight: 1 }],
        };
        const general = { ...at('general', '2026-09-01'), programIds: [] };
        const answer = answerFor([general, { ...general, id: 'named', requirementId: 'no-such' }], talksOnly);
        expect(answer.unfiled).toEqual([]);
        expect(answer.unfiledMore).toBe(0);
        expect(answer.explanation).not.toContain('are not filed');
        // A requirement that lists no types takes any source, so there the row is listed.
        const anySource = { id: 'program-example', requirements: [{ id: 'any', label: 'Any', evidenceTypes: [], minCount: 1, weight: 1 }] };
        expect(answerFor([general], anySource).unfiled.map((row) => [row.id, row.reason])).toEqual([['general', 'none']]);
      });

      it('lists no row an import made, whatever it names, and nothing for a program scored in credits', () => {
        const imported = { ...at('imported', '2026-09-01', 'no-such'), sourceId: 'example-file:row-1' };
        expect(answerFor([imported]).unfiled).toEqual([]);
        const credits = answerFor([at('h', '2026-09-01', 'no-such')], CREDITS);
        expect(credits.unfiled).toEqual([]);
        expect(credits.unfiledMore).toBe(0);
      });
    });

    it('still counts a row from another Page that names no requirement, and never lists it as unfiled', () => {
      const talk = { id: 'e-talk', title: 'A talk', date: '2026-09-01', sourceModule: 'speaking' };
      const answer = computeReadiness(fourTracks, [talk], { today: '2026-10-03' });
      expect(answer.requirements.find((r) => r.id === 'community').count).toBe(1);
      expect(answer.unfiled).toEqual([]);
      expect(answer.explanation).not.toContain('entered by hand are not filed');
    });

    it('can narrow where a row counts and never widen it', () => {
      // A content row naming `reach`: reach does not accept content, and
      // naming does not make it, so it counts nowhere (not under `content`
      // either, since it names a different requirement).
      const contentNamingReach = { ...audience, id: 'e-content', sourceModule: 'content' };
      // A manual row naming a requirement the programme does not have.
      const namingNothingReal = { ...audience, id: 'e-nowhere', requirementId: 'no-such-requirement' };
      const byId = countsOf([contentNamingReach, namingNothingReal]);
      for (const row of Object.values(byId)) expect(row.count, row.id).toBe(0);
    });

    // The frontend's ambassadorModel.test.js (`evidenceCountsToward`) mirrors
    // this rule for the checklist; its cases follow these.
    const reach = { id: 'reach', evidenceTypes: ['manual'] };
    const community = { id: 'community', evidenceTypes: ['manual', 'speaking'] };
    const anything = { id: 'any', evidenceTypes: [] };
    it.each([
      ['a manual row naming nothing counts under no requirement that lists manual', { sourceModule: 'manual' }, reach, false],
      ['…nor under the others that list it', { sourceModule: 'manual' }, community, false],
      ['…nor under one that accepts any source', { sourceModule: 'manual' }, anything, false],
      ['a row from another Page naming nothing counts where its source is listed', { sourceModule: 'speaking' }, community, true],
      ['a row of a source the requirement does not list does not count', { sourceModule: 'content' }, community, false],
      ['a requirement listing no types accepts any source', { sourceModule: 'content' }, anything, true],
      ['a manual row naming reach counts toward reach', { sourceModule: 'manual', requirementId: 'reach' }, reach, true],
      ['…and toward no other requirement that lists manual', { sourceModule: 'manual', requirementId: 'reach' }, community, false],
      ['naming never widens: a source the requirement does not list still does not count', { sourceModule: 'content', requirementId: 'reach' }, reach, false],
      ['a name that matches nothing counts nowhere', { sourceModule: 'manual', requirementId: 'nope' }, reach, false],
      ['an empty or non-text name means none', { sourceModule: 'manual', requirementId: '' }, community, false],
      ['…including null', { sourceModule: 'manual', requirementId: null }, community, false],
      ['…and for a row from another Page, none still counts', { sourceModule: 'speaking', requirementId: null }, community, true],
      ['a manual row an import made (it has a sourceId) naming nothing counts as before', { sourceModule: 'manual', sourceId: 'example-file:row-1' }, community, true],
      ['…and an empty sourceId is no sourceId', { sourceModule: 'manual', sourceId: '' }, community, false],
    ])('evidenceCountsToward: %s', (_label, item, requirement, expected) => {
      expect(evidenceCountsToward(item, requirement)).toBe(expected);
    });

    it('is explained in the readiness sentence', () => {
      const { explanation } = computeReadiness(fourTracks, [audience]);
      expect(explanation).toContain(
        'an item filed under a requirement counts toward that requirement only'
      );
      expect(explanation).toContain(
        'An item entered by hand (not one an import made) counts only once it is filed under a requirement.'
      );
    });

    it('leaves a program scored in credits alone: a row entered by hand counts toward every threshold', () => {
      const hand = { id: 'h', title: 'H', date: '2026-09-01', sourceModule: 'manual', metrics: { credits: 12 } };
      const answer = computeReadiness(CREDITS, [hand], { today: '2026-10-03' });
      expect(answer.requirements.map((r) => r.count)).toEqual([12, 12, 12, 12, 12, 12]);
      expect(answer.unfiled).toEqual([]);
      expect(evidenceCountsToward({ sourceModule: 'manual' }, reach, 'credits')).toBe(true);
    });

    it('does not let a named requirement narrow a row in a program scored in credits', () => {
      // One running total: a row filed under the first threshold still counts toward the rest.
      const first = CREDITS.requirements[0].id;
      const named = {
        id: 'n',
        title: 'N',
        date: '2026-09-01',
        sourceModule: 'manual',
        requirementId: first,
        metrics: { credits: 12 },
      };
      const answer = computeReadiness(CREDITS, [named], { today: '2026-10-03' });
      expect(answer.requirements.map((r) => r.count)).toEqual([12, 12, 12, 12, 12, 12]);
      expect(answer.unfiled).toEqual([]);
      // The sentence that explains the score says the same thing as the counts.
      expect(answer.explanation).toContain('an item counts toward every threshold whichever requirement it is filed under');
      expect(answer.explanation).not.toContain('counts toward that requirement only');
      // A name the program does not have changes nothing either.
      const ghost = { ...named, requirementId: 'not-a-requirement' };
      expect(
        computeReadiness(CREDITS, [ghost], { today: '2026-10-03' }).requirements.map((r) => r.count)
      ).toEqual([12, 12, 12, 12, 12, 12]);
      // In a program that counts items, naming still narrows.
      expect(evidenceCountsToward({ sourceModule: 'manual', requirementId: 'reach' }, reach)).toBe(true);
      expect(
        evidenceCountsToward({ sourceModule: 'manual', requirementId: 'elsewhere' }, reach)
      ).toBe(false);
    });
  });

  it('cleans upkeep and the tracker link, and refuses what is not one', () => {
    const ok = validateProgram(
      {
        upkeep: { period: 'quarter', minCount: '2', evidenceTypes: ['content', 'nope'], note: 'x' },
        contributionTrackerUrl: 'https://example.com/tracker',
      },
      { partial: true }
    );
    expect(ok.value).toEqual({
      upkeep: { period: 'quarter', minCount: 2, evidenceTypes: ['content'], note: 'x' },
      contributionTrackerUrl: 'https://example.com/tracker',
    });
    expect(validateProgram({ upkeep: null }, { partial: true }).value).toEqual({ upkeep: null });
    expect(validateProgram({ upkeep: { period: 'month', minCount: 2 } }, { partial: true }).error).toMatch(
      /upkeep.period must be one of quarter, year/
    );
    expect(validateProgram({ upkeep: { period: 'year', minCount: 0 } }, { partial: true }).error).toMatch(
      /upkeep.minCount must be at least 1/
    );
    expect(
      validateProgram({ contributionTrackerUrl: 'javascript:alert(1)' }, { partial: true }).error
    ).toMatch(/contributionTrackerUrl must be an http\(s\) URL/);
  });
});
