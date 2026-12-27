/**
 * Programs held from the first day, their points sheet, and a built-in
 * program that left the catalogue (joining-rule.js, points-reader.js,
 * seed-retire.js). Made-up programs only, except the ids the code itself holds.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAmbassadorHandlers } from '../ambassador.js';
import { ambassadorCalendarDates } from '../calendar/collectors.js';
import { ambassadorAttention } from './attention.js';
import { checkJoining, isMemberFromStart } from './joining-rule.js';
import { pointsToEvidence, POINTS_SKIP_REASONS } from './points-reader.js';
import { csvDate } from './import-readers.js';
import { programState } from './program-state.js';
import { computeReadiness, evidenceCountsToward } from './readiness.js';
import { DEFAULT_PROGRAMS, currentSeedRevision } from './programs.js';
import { seedBackfillFor } from './seeding.js';
import { RETIRED_SEED_IDS } from './seed-retire.js';

const TODAY = '2026-12-27';
const MEMBER = {
  id: 'program-example',
  docType: 'program',
  name: 'Example Program',
  enabled: true,
  joining: { model: 'member', since: '2026-03-01' },
  scoring: { unit: 'credits', tiers: [{ label: 'First', credits: 10 }, { label: 'Second', credits: 20 }] },
  requirements: [
    { id: 'tier-10', label: 'First', evidenceTypes: ['manual'], minCount: 10, weight: 1 },
    { id: 'tier-20', label: 'Second', evidenceTypes: ['manual'], minCount: 20, weight: 1 },
  ],
};

/** An in-memory store whose rows carry a version; a guarded write on an old one is refused (412). */
function memStore(rows = []) {
  let version = 0;
  const data = new Map(rows.map((row) => [row.id, { ...row, _etag: `v${++version}` }]));
  return {
    data,
    queryDocs: vi.fn(async (_name, _query, params) => {
      const param = (key) => params?.find((p) => p.name === key)?.value;
      const all = [...data.values()].map((row) => ({ ...row }));
      if (param('@sourceModule') !== undefined) {
        return all.filter((r) => r.sourceId === param('@sourceId') && r.softDeletedAt).slice(0, 1);
      }
      return all.filter((r) => r.docType === param('@docType') && !r.softDeletedAt);
    }),
    readDoc: vi.fn(async (_name, id) => (data.has(id) ? { ...data.get(id) } : null)),
    createDoc: vi.fn(async (_name, doc) => {
      if (data.has(doc.id)) throw Object.assign(new Error('Conflict'), { code: 409 });
      data.set(doc.id, { ...doc, _etag: `v${++version}` });
      return { ...data.get(doc.id) };
    }),
    upsertDoc: vi.fn(async (_name, doc) => doc),
    patchDoc: vi.fn(async (_name, id, updates, { ifMatch } = {}) => {
      if (ifMatch && data.get(id)._etag !== ifMatch) {
        throw Object.assign(new Error('Precondition failed'), { code: 412 });
      }
      data.set(id, { ...data.get(id), ...updates, _etag: `v${++version}` });
      return { ...data.get(id) };
    }),
  };
}

const handlers = (store) =>
  createAmbassadorHandlers({
    guard: {
      requireRole: async () => ({ user: { oid: 'u1' }, role: 'publisher', error: null }),
    },
    store,
    now: () => new Date(`${TODAY}T12:00:00.000Z`),
    uuid: () => 'uuid-example',
    log: { error: vi.fn(), info: vi.fn() },
  });
const request = (body) => ({
  query: { get: () => null },
  params: {},
  headers: { get: () => null },
  json: async () => body,
});
const context = { error: vi.fn() };
const parse = (res) => JSON.parse(res.body);

describe('how a membership is joined', () => {
  it('keeps null and nothing as by application, and a member with or without a day', () => {
    for (const blank of [null, undefined, '']) expect(checkJoining(blank)).toEqual({ value: null });
    expect(checkJoining({ model: 'member' })).toEqual({ value: { model: 'member', since: null } });
    expect(checkJoining({ model: 'member', since: '2027-01-01', extra: 1 })).toEqual({
      value: { model: 'member', since: '2027-01-01' },
    });
  });

  it('refuses a way it does not know, and a day that is not one', () => {
    for (const bad of ['member', [], { model: 'invited' }, {}, { model: 'member', since: 'soon' }]) {
      expect(checkJoining(bad).error, JSON.stringify(bad)).toMatch(/^joining/);
    }
  });

  it('is Active from the first day with no application, whatever an old one says', () => {
    const application = { programId: MEMBER.id, status: 'interested', stateModel: 2 };
    for (const app of [null, application, { ...application, status: 'denied' }]) {
      expect(programState({ program: MEMBER, application: app, today: TODAY })).toMatchObject({
        state: 'active',
        startDate: '2026-03-01',
        due: null,
        needsDates: false,
      });
    }
    expect(isMemberFromStart({ joining: null })).toBe(false);
    expect(programState({ program: { ...MEMBER, joining: null }, today: TODAY }).state).toBe('none');
  });

  it('asks for no submission or renewal date, on the Dashboard or the Calendar', () => {
    const application = {
      id: 'application-example',
      programId: MEMBER.id,
      status: 'interested',
      stateModel: 2,
      submissionDeadline: '2026-12-30',
    };
    const items = (program) =>
      ambassadorAttention({ programs: [program], applications: [application], today: TODAY });
    expect(items(MEMBER)).toEqual([]);
    expect(items({ ...MEMBER, joining: null })).toHaveLength(1);
    expect(ambassadorCalendarDates(application, MEMBER, TODAY).submissionDeadline).toBeNull();
    expect(
      ambassadorCalendarDates(application, { ...MEMBER, joining: null }, TODAY).submissionDeadline
    ).toBe('2026-12-30');
  });
});

describe('the period a program scored in credits is read over', () => {
  const row = (id, date, credits) => ({
    id, date, sourceModule: 'manual', programIds: [MEMBER.id], metrics: { credits },
  });
  const evidence = [row('a', '2026-12-30', 9), row('b', '2027-01-02', 4)];

  it('is the calendar year, so the count starts again in January', () => {
    const read = (today) => computeReadiness(MEMBER, evidence, { today });
    expect(read('2026-12-31').requirements[0].count).toBe(9);
    const january = read('2027-01-05');
    expect(january.requirements[0].count).toBe(4);
    expect(january.period).toEqual({ start: '2027-01-01', end: '2027-12-31', default: true });
    expect(january.explanation).toMatch(/in the calendar year 2027/);
    expect(january.expiring).toEqual([]);
  });

  it('stays the twelve months ending today for every other program', () => {
    const items = { ...MEMBER, scoring: null };
    expect(computeReadiness(items, evidence, { today: '2027-01-05' }).period).toEqual({
      start: '2026-01-05',
      end: '2027-01-05',
      default: true,
    });
  });
});

const read = (text) => pointsToEvidence(text, { programId: MEMBER.id, dateOf: csvDate });

describe('the points sheet reader', () => {
  it('finds the header under a title, whatever the columns are called', () => {
    const { items, skipped } = read(
      'My points,,,\n\nCategory,Date Earned,Event Name,Credits Earned\nSurvey,3/4/2026,First survey,1\nTotal,,,1\n'
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'First survey',
      date: '2026-03-04',
      description: 'Survey',
      metrics: { credits: 1 },
    });
    // The total line has no date, so it is not an activity.
    expect(skipped).toBe(1);
  });

  it('skips a row with no points and says why, and reads 0, a decimal and a thousands comma', () => {
    const { items, reasons } = read(
      'Date,Activity,Points\n2026-01-01,A,\n2026-01-02,B,0\n2026-01-03,C,2.5\n2026-01-04,D,"1,250"\n2026-01-05,E,n/a\n2026-01-06,F,-3\n'
    );
    expect(items.map((i) => i.metrics.credits)).toEqual([0, 2.5, 1250]);
    expect(reasons).toEqual({ [POINTS_SKIP_REASONS.points]: 3 });
  });

  it('keeps two equal rows apart, and gives the same row the same id next time', () => {
    const text = 'Date,Activity,Points\n2026-01-01,Survey,1\n2026-01-01,survey ,1\n';
    const first = read(text).items.map((i) => i.sourceId);
    expect(new Set(first).size).toBe(2);
    expect(read(text).items.map((i) => i.sourceId)).toEqual(first);
    const other = pointsToEvidence(text, { programId: 'program-other', dateOf: csvDate });
    expect(other.items[0].sourceId).not.toBe(first[0]);
  });

  it('answers an error, not an empty import, for a sheet with no such header', () => {
    expect(read('Name,Tier\nExample Person,First\n').error).toMatch(/No header row/);
    expect(read('').error).toMatch(/No header row/);
  });
});

describe('POST evidence/import with a points sheet', () => {
  const send = (h, text, programIds = [MEMBER.id]) =>
    h.importEvidence(request({ reader: 'program-points', text, programIds }), context);
  const HEAD = 'Date,Activity,Points\n';
  const evidenceOf = (store) => [...store.data.values()].filter((d) => d.docType === 'evidence');

  it('adds each row once, and on the next sheet takes only the points that changed', async () => {
    const store = memStore([MEMBER]);
    const h = handlers(store);
    const first = parse(await send(h, `${HEAD}2026-05-01,Survey,1\n2026-06-01,Preview,3\n`));
    expect(first.created).toHaveLength(2);
    expect(first.updated).toEqual([]);

    const preview = evidenceOf(store).find((r) => r.title === 'Preview');
    store.data.set(preview.id, { ...preview, notes: 'My note.', metrics: { ...preview.metrics, reach: 5 } });
    const second = parse(await send(h, `${HEAD}2026-05-01,Survey,1\n2026-06-01,Preview,6\n2026-07-01,Group,3\n`));
    expect(second.created).toHaveLength(1);
    expect(second.updated).toEqual([preview.id]);
    expect(second.notInFile).toBe(0);
    expect(store.data.get(preview.id)).toMatchObject({ notes: 'My note.', metrics: { credits: 6, reach: 5 } });
    expect(evidenceOf(store)).toHaveLength(3);

    // The same sheet again changes nothing.
    const writes = store.patchDoc.mock.calls.length;
    const third = parse(await send(h, `${HEAD}2026-05-01,Survey,1\n2026-06-01,Preview,6\n2026-07-01,Group,3\n`));
    expect([third.created, third.updated]).toEqual([[], []]);
    expect(store.patchDoc.mock.calls.length).toBe(writes);
  });

  it('counts the rows an earlier sheet had and this one does not, and deletes none', async () => {
    const store = memStore([MEMBER]);
    const h = handlers(store);
    await send(h, `${HEAD}2026-05-01,Survey,1\n2026-06-01,Preview,3\n`);
    const answer = parse(await send(h, `${HEAD}2026-06-01,Preview,3\n`));
    expect(answer.notInFile).toBe(1);
    expect(evidenceOf(store).every((row) => !row.softDeletedAt)).toBe(true);
  });

  it('gives a row typed by hand for the same activity the sheet’s points, and adds no second one', async () => {
    const hand = {
      id: 'e-hand', docType: 'evidence', title: 'Survey', date: '2026-05-01',
      sourceModule: 'manual', programIds: [MEMBER.id], metrics: { credits: null },
    };
    const store = memStore([MEMBER, hand]);
    const answer = parse(await send(handlers(store), `${HEAD}2026-05-01,Survey,1\n`));
    expect(answer.linked).toEqual(['e-hand']);
    expect(answer.updated).toEqual(['e-hand']);
    expect(store.data.get('e-hand').metrics.credits).toBe(1);
    expect(evidenceOf(store)).toHaveLength(1);
  });

  it('refuses no program, two, one that is not there, and one that counts no points', async () => {
    const plain = { ...MEMBER, id: 'program-plain', scoring: null };
    const store = memStore([MEMBER, plain]);
    const h = handlers(store);
    for (const ids of [[], [MEMBER.id, plain.id], ['program-missing'], [plain.id]]) {
      const res = await send(h, `${HEAD}2026-05-01,Survey,1\n`, ids);
      expect(res.status, ids.join()).toBe(400);
    }
    expect((await send(h, 'Name,Tier\nA,B\n')).status).toBe(400);
    expect(evidenceOf(store)).toEqual([]);
  });
});

describe('importing a points sheet over what the owner did', () => {
  const HEAD = 'Date,Activity,Points\n';
  const send = async (store, text) =>
    parse(
      await handlers(store).importEvidence(
        request({ reader: 'program-points', text, programIds: [MEMBER.id] }),
        context
      )
    );
  const titled = (store, title) => [...store.data.values()].find((r) => r.title === title);

  it('leaves a deleted row deleted, with its notes, and says so', async () => {
    const store = memStore([MEMBER]);
    await send(store, `${HEAD}2026-05-01,Survey,1\n`);
    const row = titled(store, 'Survey');
    store.data.set(row.id, { ...row, notes: 'Mine.', softDeletedAt: '2026-06-01T00:00:00.000Z' });
    const answer = await send(store, `${HEAD}2026-05-01,Survey,2\n`);
    expect(answer).toMatchObject({ created: [], restored: [], updated: [], leftDeleted: 1 });
    expect(titled(store, 'Survey')).toMatchObject({ notes: 'Mine.', metrics: { credits: 1 } });
    expect(titled(store, 'Survey').softDeletedAt).toBeTruthy();
  });

  it('counts a row typed in other words in the sheet’s year, and no other', async () => {
    const hand = (id, date, credits, programIds = [MEMBER.id]) => ({
      id, docType: 'evidence', title: `Typed ${id}`, date, sourceModule: 'manual', programIds, metrics: { credits },
    });
    const store = memStore([
      MEMBER,
      hand('a', '2026-05-01', 1),
      hand('b', '2025-05-01', 1),
      hand('c', '2026-05-01', null),
      hand('d', '2026-05-01', 1, ['program-other']),
    ]);
    expect((await send(store, `${HEAD}2026-05-01,Survey,1\n`)).byHand).toBe(1);
  });

  it('says nothing of last year’s rows when the sheet is this year’s', async () => {
    const store = memStore([MEMBER]);
    await send(store, `${HEAD}2025-05-01,Survey,1\n`);
    expect((await send(store, `${HEAD}2026-05-01,Survey,1\n`)).notInFile).toBe(0);
  });

  it('passes over a row other saves keep busy, and imports the rest', async () => {
    const store = memStore([MEMBER]);
    await send(store, `${HEAD}2026-05-01,Survey,1\n`);
    store.patchDoc.mockRejectedValue(Object.assign(new Error('Precondition failed'), { code: 412 }));
    const answer = await send(store, `${HEAD}2026-05-01,Survey,2\n2026-06-01,Preview,3\n`);
    expect(answer).toMatchObject({ busy: 1, updated: [] });
    expect(answer.created).toHaveLength(1);
  });
});

describe('dates and cleared tiers', () => {
  it('reads the ways a sheet writes a day', () => {
    const days = {
      '3/4/26': '2026-03-04', '4-Mar-2026': '2026-03-04', '4 March 26': '2026-03-04',
      'March 4, 2026': '2026-03-04', 'Sept. 9, 2026': '2026-09-09', '04.03.2026': '2026-03-04',
      '25/12/2026': '2026-12-25', '3/4/2026 09:30': '2026-03-04', '31-Feb-2026': null, 'May 2026': null,
    };
    for (const [text, day] of Object.entries(days)) expect(csvDate(text), text).toBe(day);
  });

  it('never puts back tiers the owner removed', () => {
    const seed = DEFAULT_PROGRAMS.find((p) => p.scoring);
    const stored = { ...seed, seeded: true, seedRevision: currentSeedRevision(seed.id) };
    expect(seedBackfillFor({ ...stored, scoring: null }, seed)).toBeNull();
    const { scoring, ...older } = stored;
    expect(seedBackfillFor(older, seed)).toEqual({ scoring });
  });

  it('counts only rows filed there for a requirement that asks for it', () => {
    const requirement = { id: 'feedback', evidenceTypes: ['manual'], filedOnly: true };
    const imported = { sourceModule: 'manual', sourceId: 'class:1' };
    expect(evidenceCountsToward(imported, requirement)).toBe(false);
    expect(evidenceCountsToward({ ...imported, requirementId: 'feedback' }, requirement)).toBe(true);
    expect(evidenceCountsToward(imported, { ...requirement, filedOnly: undefined })).toBe(true);
  });
});

describe('a built-in program that left the catalogue', () => {
  const [id] = RETIRED_SEED_IDS;
  const stored = { id, docType: 'program', name: 'Left the catalogue', seeded: true, enabled: true };
  const listed = async (store) =>
    parse(await handlers(store).listPrograms(request(), context)).items.some((p) => p.id === id);

  it('is marked deleted on the next read, once, and is not added again', async () => {
    const store = memStore([stored]);
    expect(await listed(store)).toBe(false);
    expect(store.data.get(id)).toMatchObject({ enabled: false, softDeletedAt: expect.any(String) });
    const marks = () => store.patchDoc.mock.calls.filter((call) => call[1] === id).length;
    expect(marks()).toBe(1);
    expect(await listed(store)).toBe(false);
    expect(marks()).toBe(1);
  });

  it('stays when it has an application, or is a program the owner made', async () => {
    const application = { id: 'application-example', docType: 'application', programId: id, status: 'interested' };
    expect(await listed(memStore([stored, application]))).toBe(true);
    expect(await listed(memStore([{ ...stored, seeded: undefined }]))).toBe(true);
  });
});
