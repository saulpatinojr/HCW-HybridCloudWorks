/**
 * A program's technologies (#1985): what a save may send, what is stored,
 * and what every route that answers a program sends back.
 *
 * The names come from the site's provider list, read here from the list
 * itself, so this file retypes no name that is on it. The programs are
 * made up ("Example Program"); the built-in catalogue is only read through
 * the list route, never named.
 */
import { describe, it, expect, vi } from 'vitest';
import { STORED_PROVIDER_VALUES } from '../cms/content-update-validation.js';
import { TECHNOLOGIES_MAX } from '../cms/technology-list.js';
import { validateSpeakerEventData } from '../admin-identity/speaker-event-rules.js';
import { createAmbassadorHandlers } from './handlers.js';
import { checkProgramTechnologies, programAnswer } from './program-technologies.js';
import { validateApplication, validateProgram } from './validate.js';

/** Every name on the provider list, as it is stored, and three of them to work with. */
const ALL = Object.values(STORED_PROVIDER_VALUES);
const [FIRST, SECOND, THIRD] = ALL;
/** A name the list does not hold. */
const OFF_LIST = 'Example Cloud';

const PROGRAM_ID = 'program-example';
const storedProgram = (fields = {}) => ({
  id: PROGRAM_ID,
  docType: 'program',
  name: 'Example Program',
  provider: 'Example Organisation',
  enabled: true,
  order: 1,
  requirements: [],
  ...fields,
});

const technologiesOf = (technologies) => validateProgram({ name: 'Example Program', technologies });

describe('the check on a program’s technologies', () => {
  it('has three names to work with, all different', () => {
    expect(new Set([FIRST, SECOND, THIRD]).size).toBe(3);
  });

  it('accepts every name on the provider list', () => {
    expect(technologiesOf(ALL).value.technologies).toEqual(ALL);
  });

  it('stores each name once, spelled as the list stores it, in the order sent', () => {
    const sent = [SECOND, FIRST.toLowerCase(), FIRST, SECOND.toUpperCase(), THIRD];
    expect(technologiesOf(sent).value.technologies).toEqual([SECOND, FIRST, THIRD]);
  });

  it('refuses a name that is not on the list, and says which names are', () => {
    for (const technologies of [[OFF_LIST], [FIRST, ''], [FIRST, 7], [null], [[FIRST]]]) {
      const checked = technologiesOf(technologies);
      expect(checked.value, JSON.stringify(technologies)).toBeUndefined();
      expect(checked.error).toMatch(/^technologies must each be one of: /);
      expect(checked.error).toContain(FIRST);
      // The sentence lists what is allowed; it does not repeat what was sent.
      expect(checked.error).not.toContain(OFF_LIST);
    }
  });

  it('refuses more entries than one save takes, repeats included', () => {
    const atMost = Array.from({ length: TECHNOLOGIES_MAX }, () => FIRST);
    expect(technologiesOf(atMost).value.technologies).toEqual([FIRST]);
    expect(technologiesOf([...atMost, FIRST]).error).toBe(
      `technologies takes at most ${TECHNOLOGIES_MAX} entries`
    );
  });

  it('refuses anything that is not a list', () => {
    for (const technologies of [FIRST, 42, true, { 0: FIRST }]) {
      expect(technologiesOf(technologies).error, JSON.stringify(technologies)).toBe(
        'technologies must be a list'
      );
    }
  });

  it('reads an empty list, and null, as "none"', () => {
    expect(technologiesOf([]).value.technologies).toEqual([]);
    expect(technologiesOf(null).value.technologies).toEqual([]);
  });

  it('adds nothing to a save that does not send the field, whole or partial', () => {
    const whole = validateProgram({ name: 'Example Program' });
    expect(whole.error).toBeUndefined();
    expect(Object.hasOwn(whole.value, 'technologies')).toBe(false);
    expect(validateProgram({ provider: 'Example Organisation' }, { partial: true })).toEqual({
      value: { provider: 'Example Organisation' },
    });
  });

  it('counts a value of undefined as not sent, so no update carries one', () => {
    // No request can send `undefined`, but the validator is exported, and the
    // store reads an undefined value in an update as "delete this field".
    expect(checkProgramTechnologies(undefined)).toEqual({ value: undefined });
    for (const options of [undefined, { partial: true }]) {
      const checked = validateProgram({ name: 'Example Program', technologies: undefined }, options);
      expect(checked.value).toEqual({ name: 'Example Program' });
      expect(Object.hasOwn(checked.value, 'technologies')).toBe(false);
    }
  });

  it('answers a partial save that sends only the field with only the field', () => {
    expect(validateProgram({ technologies: [FIRST, FIRST] }, { partial: true })).toEqual({
      value: { technologies: [FIRST] },
    });
  });

  it('gives a program and a talk the same answer for the same list: one set of rules', () => {
    const gap = [FIRST];
    gap.length = 2; // a list with a gap in it
    const cases = [
      ALL,
      [],
      null,
      [SECOND, FIRST.toLowerCase(), FIRST],
      [OFF_LIST],
      [FIRST, 7],
      gap,
      FIRST,
      Array.from({ length: TECHNOLOGIES_MAX + 1 }, () => FIRST),
    ];
    for (const technologies of cases) {
      const program = technologiesOf(technologies);
      const talk = validateSpeakerEventData({ technologies });
      expect(program.error, JSON.stringify(technologies)).toBe(talk.error);
      expect(program.value?.technologies).toEqual(talk.value?.technologies);
    }
  });
});

describe('a stored program as a route answers it', () => {
  it('reads a program stored without the field as an empty list, and changes nothing else', () => {
    const stored = storedProgram();
    expect(programAnswer(stored)).toEqual({ ...stored, technologies: [], joining: null });
    expect(Object.hasOwn(stored, 'technologies')).toBe(false);
  });

  it('answers the stored list, and leaves out a stored entry that is not text', () => {
    expect(programAnswer(storedProgram({ technologies: [SECOND, FIRST] })).technologies).toEqual([
      SECOND,
      FIRST,
    ]);
    for (const odd of [null, FIRST, 7, {}]) {
      expect(programAnswer(storedProgram({ technologies: odd })).technologies).toEqual([]);
    }
    expect(programAnswer(storedProgram({ technologies: [FIRST, 7, '', FIRST] })).technologies).toEqual([
      FIRST,
    ]);
  });
});

// ── the routes ────────────────────────────────────────────────────────────────

const context = { log: vi.fn(), error: vi.fn() };
const LEVEL = { viewer: 1, editor: 2, publisher: 3, super_admin: 4 };

/** A guard that answers the given role for every call. */
const guardAs = (role) => ({
  requireRole: vi.fn(async (_request, required) =>
    LEVEL[role] >= LEVEL[required]
      ? { user: { oid: 'u1', email: 'owner@example.test' }, role, error: null }
      : { user: null, role: null, error: { status: 403, body: '{}' } }
  ),
});

const makeRequest = ({ params = {}, body } = {}) => ({
  query: { get: () => null },
  params,
  headers: { get: () => 'vitest' },
  json: async () => body,
});

/** The `ambassador` container held in memory, with the rows a test starts from. */
function memStore(rows = []) {
  const held = new Map(rows.map((row) => [row.id, row]));
  const mine = (name) => name === 'ambassador';
  return {
    held,
    queryDocs: vi.fn(async (_name, _query, params) => {
      const docType = params?.find((p) => p.name === '@docType')?.value;
      return [...held.values()].filter((row) => row.docType === docType && !row.softDeletedAt);
    }),
    readDoc: vi.fn(async (name, id) => (mine(name) && held.get(id)) || null),
    createDoc: vi.fn(async (_name, doc) => {
      held.set(doc.id, doc);
      return doc;
    }),
    // Audit rows go to another container; only this one is kept.
    upsertDoc: vi.fn(async (name, doc) => {
      if (mine(name)) held.set(doc.id, doc);
      return doc;
    }),
    patchDoc: vi.fn(async (_name, id, updates) => {
      const next = { ...held.get(id), ...updates };
      held.set(id, next);
      return next;
    }),
  };
}

let counter = 0;
const handlersFor = (store, role = 'super_admin') =>
  createAmbassadorHandlers({
    guard: guardAs(role),
    store,
    now: () => new Date('2026-12-01T12:00:00.000Z'),
    uuid: () => `id-${++counter}`,
    log: { error: vi.fn() },
  });

const parse = (res) => JSON.parse(res.body);
const patchProgram = (handlers, body) =>
  handlers.patchProgram(makeRequest({ params: { id: PROGRAM_ID }, body }), context);
/** What the one patch of the example program sent to the store. */
const patchSent = (store) => store.patchDoc.mock.calls.find(([, id]) => id === PROGRAM_ID)[2];

describe('GET cms/ambassador/programs', () => {
  it('answers every program with a list, and writes the field onto none that lacks it', async () => {
    const store = memStore([storedProgram(), storedProgram({ id: 'program-example-2', technologies: [THIRD] })]);
    const body = parse(await handlersFor(store, 'editor').listPrograms(makeRequest(), context));

    expect(body.items.length).toBeGreaterThan(2); // the two above, and the built-in catalogue
    expect(body.items.every((program) => Array.isArray(program.technologies))).toBe(true);
    const byId = new Map(body.items.map((program) => [program.id, program]));
    expect(byId.get(PROGRAM_ID).technologies).toEqual([]);
    expect(byId.get('program-example-2').technologies).toEqual([THIRD]);

    // The built-in catalogue names no technologies, and nothing was stored to say so.
    const builtIn = body.items.filter((program) => program.seeded);
    expect(builtIn.length).toBeGreaterThan(0);
    expect(builtIn.every((program) => program.technologies.length === 0)).toBe(true);
    const storedWithout = [...store.held.values()].filter((row) => !Object.hasOwn(row, 'technologies'));
    expect(storedWithout).toHaveLength(builtIn.length + 1);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});

describe('POST cms/ambassador/programs', () => {
  const create = (handlers, body) => handlers.createProgram(makeRequest({ body }), context);

  it('stores an empty list for a program created without the field', async () => {
    const store = memStore();
    const body = parse(await create(handlersFor(store), { name: 'Example Program' }));
    expect(body.item.technologies).toEqual([]);
    expect(store.held.get(body.id).technologies).toEqual([]);
  });

  it('stores the checked list, and answers it', async () => {
    const store = memStore();
    const res = await create(handlersFor(store), {
      name: 'Example Program',
      technologies: [SECOND, FIRST.toLowerCase(), SECOND],
    });
    expect(res.status).toBe(200);
    expect(parse(res).item.technologies).toEqual([SECOND, FIRST]);
    expect(store.held.get(parse(res).id).technologies).toEqual([SECOND, FIRST]);
  });

  it('answers 400 with the sentence, and stores nothing, for a name off the list', async () => {
    const store = memStore();
    const res = await create(handlersFor(store), { name: 'Example Program', technologies: [OFF_LIST] });
    expect(res.status).toBe(400);
    expect(parse(res).error).toMatch(/^technologies must each be one of: /);
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe('PATCH cms/ambassador/programs/{id}', () => {
  it('saves the checked list and answers it', async () => {
    const store = memStore([storedProgram()]);
    const res = await patchProgram(handlersFor(store), { technologies: [THIRD, FIRST, THIRD] });
    expect(res.status).toBe(200);
    expect(parse(res).item.technologies).toEqual([THIRD, FIRST]);
    expect(store.held.get(PROGRAM_ID).technologies).toEqual([THIRD, FIRST]);
  });

  it('leaves the stored list as it is when a save does not send the field', async () => {
    const store = memStore([storedProgram({ technologies: [FIRST, SECOND] })]);
    const res = await patchProgram(handlersFor(store), { description: 'A new description.' });
    expect(res.status).toBe(200);
    expect(Object.hasOwn(patchSent(store), 'technologies')).toBe(false);
    expect(store.held.get(PROGRAM_ID).technologies).toEqual([FIRST, SECOND]);
    expect(parse(res).item.technologies).toEqual([FIRST, SECOND]);
  });

  it('answers an empty list for a stored program without the field, and does not write one', async () => {
    const store = memStore([storedProgram()]);
    const res = await patchProgram(handlersFor(store), { description: 'A new description.' });
    expect(parse(res).item.technologies).toEqual([]);
    expect(Object.hasOwn(store.held.get(PROGRAM_ID), 'technologies')).toBe(false);
  });

  it('clears the list with an empty list, or with null', async () => {
    for (const cleared of [[], null]) {
      const store = memStore([storedProgram({ technologies: [FIRST] })]);
      const res = await patchProgram(handlersFor(store), { technologies: cleared });
      expect(parse(res).item.technologies).toEqual([]);
      expect(store.held.get(PROGRAM_ID).technologies).toEqual([]);
    }
  });

  it('answers 400 and writes nothing for a name off the list, too many, or not a list', async () => {
    const tooMany = Array.from({ length: TECHNOLOGIES_MAX + 1 }, () => FIRST);
    for (const technologies of [[FIRST, OFF_LIST], tooMany, FIRST]) {
      const store = memStore([storedProgram({ technologies: [SECOND] })]);
      const res = await patchProgram(handlersFor(store), { technologies });
      expect(res.status).toBe(400);
      expect(parse(res).error).toMatch(/^technologies /);
      expect(store.patchDoc).not.toHaveBeenCalled();
      expect(store.held.get(PROGRAM_ID).technologies).toEqual([SECOND]);
    }
  });

  it('sends the store an update with no undefined value and no dotted key', async () => {
    const store = memStore([storedProgram()]);
    await patchProgram(handlersFor(store), { technologies: [FIRST], description: 'A new description.' });
    const sent = patchSent(store);
    expect(Object.keys(sent).sort()).toEqual(['description', 'technologies', 'updatedAt']);
    expect(Object.values(sent).includes(undefined)).toBe(false);
    expect(Object.keys(sent).some((key) => key.includes('.'))).toBe(false);
  });

  it('asks for the same role as every other program setting, and records field names only', async () => {
    const store = memStore([storedProgram()]);
    for (const role of ['editor', 'publisher']) {
      const refused = await patchProgram(handlersFor(store, role), { technologies: [FIRST] });
      expect(refused.status, role).toBe(403);
    }
    expect(store.patchDoc).not.toHaveBeenCalled();

    expect((await patchProgram(handlersFor(store), { technologies: [FIRST] })).status).toBe(200);
    const audit = store.upsertDoc.mock.calls
      .map(([, row]) => row)
      .find((row) => row.action === 'ambassador_program_updated');
    expect(audit.details).toEqual({ programId: PROGRAM_ID, fields: ['technologies'] });
  });
});

describe('an application of a program that names technologies', () => {
  it('keeps no copy of them: the program is the one record that holds the list', async () => {
    const store = memStore([storedProgram({ technologies: [FIRST, SECOND] })]);
    const handlers = handlersFor(store, 'editor');
    const created = parse(
      await handlers.createApplication(makeRequest({ body: { programId: PROGRAM_ID } }), context)
    );
    expect(created.item.programId).toBe(PROGRAM_ID);
    expect(Object.hasOwn(created.item, 'technologies')).toBe(false);

    const listed = parse(await handlers.listApplications(makeRequest(), context));
    expect(listed.items).toHaveLength(1);
    expect(Object.hasOwn(listed.items[0], 'technologies')).toBe(false);

    // And a save cannot put one there: the field is not an application's.
    expect(validateApplication({ programId: PROGRAM_ID, technologies: [FIRST] }).error).toBe(
      'Unknown application field(s): technologies'
    );
  });
});
