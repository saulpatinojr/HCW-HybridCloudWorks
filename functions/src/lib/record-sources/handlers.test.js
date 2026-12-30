/**
 * The route that lists a record source, `GET cms/records/{source}`
 * (handlers.js). What must hold: a role below the source's own is refused;
 * an agent key (an API key an outside agent uses) is refused a source whose
 * switch is off, both by the key guard's route table and by the handler
 * itself; an unknown source is a 404 only for someone signed in; a
 * failure answers a fixed sentence, never the error's own text; and an
 * extra field (#1984) is answered only when asked for, and never to a key
 * whose switch for the Page that owns the record is off; and the stored
 * recordings are listed without their transcripts, and to no agent key.
 */
import { describe, it, expect, vi } from 'vitest';
import { InvocationContext } from '@azure/functions';
import { withAgentAccess } from '../agent-content/admin-access.js';
import { PICKABLE_RECORDINGS_QUERY } from '../admin-integrations/recording-picks.js';
import { LIVE_CONTENT_QUERY, LIVE_CONTENT_QUERY_WITH_SUMMARY } from '../ambassador/import-readers.js';
import { AGENT_USER, CAPABILITY_IDS, defaultCapabilities, generateKey } from '../agent-content/keys.js';
import { createRecordSourceHandlers } from './handlers.js';
import { RECORD_SOURCES, agentSectionOf } from './sources.js';

/** The sources an agent key's switch can open: every source but the ones that name no switch. */
const KEYED_SOURCES = RECORD_SOURCES.filter((source) => agentSectionOf(source.id));

const LEVEL = { viewer: 1, editor: 2, publisher: 3, super_admin: 4 };

/** A role guard that answers as a signed-in person holding `role`. */
const guardAs = (role) => ({
  requireRole: vi.fn(async (_request, required) =>
    LEVEL[role] >= LEVEL[required]
      ? { user: { oid: 'person-1' }, role, error: null }
      : { user: null, role: null, error: { status: 403, body: JSON.stringify({ ok: false, error: 'Forbidden' }) } }
  ),
});

const TALKS = [
  // One talk that names two technologies, and one saved without the field.
  { id: 'event-101', eventName: 'Example Talk', date: '2026-08-14', technologies: ['Azure', 'Terraform'] },
  { id: 'event-102', eventName: 'Another Example Talk', date: '2026-09-01' },
];
const CERTIFICATIONS = [
  { id: 'cert-1', name: 'Example Certification', issueDate: '2026-01-10', issuer: 'Example Issuer' },
];
const PIECES = [
  { id: 'live-1', title: 'Example live piece', Live: true, contentStatus: 'published', cloudProvider: 'Example Cloud' },
  { id: 'draft-1', title: 'Example draft', Live: false, contentStatus: 'drafting' },
];

/** A store with the three sources' rows and, when given, one agent key's record. */
function fakeStore({ keyRecord = null, failWith = null, rows = null } = {}) {
  rows = rows || { speakerevents: TALKS, certifications: CERTIFICATIONS, content: PIECES };
  return {
    queryDocs: vi.fn(async (container) => {
      if (failWith) throw failWith;
      return rows[container] || [];
    }),
    readDoc: vi.fn(async (container, id) =>
      container === 'admin_config' && keyRecord && id === keyRecord.id ? keyRecord : null
    ),
  };
}

const SECRET = generateKey();

/**
 * A request as the route and the key guard see it. `addressSource` is the
 * name in the address, which the key guard reads; it is `source`, the name
 * the host hands the handler, unless a test makes the two differ.
 */
function request({ source, query = {}, key = null, addressSource = source } = {}) {
  const headers = new Map(key ? [['authorization', `Bearer ${key}`]] : []);
  const search = new URLSearchParams(query);
  return {
    method: 'GET',
    url: `https://api.example.test/api/cms/records/${addressSource ?? ''}?${search}`,
    params: source === undefined ? {} : { source },
    query: search,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
  };
}

const context = () => ({ error: vi.fn(), log: vi.fn() });
const parse = (response) => JSON.parse(response.body);

describe('GET cms/records/{source}', () => {
  it('answers the rows, how many matched and the technologies on offer', async () => {
    const store = fakeStore();
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    const response = await handlers.listRecords(request({ source: 'speaking' }), context());
    expect(response.status).toBe(200);
    expect(parse(response)).toEqual({
      success: true,
      rows: [
        {
          id: 'event-102',
          title: 'Another Example Talk',
          date: '2026-09-01',
          url: null,
          technology: '',
          technologies: [],
        },
        {
          id: 'event-101',
          title: 'Example Talk',
          date: '2026-08-14',
          url: null,
          technology: 'Azure',
          technologies: ['Azure', 'Terraform'],
        },
      ],
      total: 2,
      technologies: ['Azure', 'Terraform'],
    });
  });

  it('answers a talk under each technology it names', async () => {
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store: fakeStore() });
    for (const technology of ['Azure', 'terraform']) {
      const found = parse(
        await handlers.listRecords(request({ source: 'speaking', query: { technology } }), context())
      );
      expect(found.rows.map((row) => row.id), technology).toEqual(['event-101']);
      expect(found.total, technology).toBe(1);
      // The pull-down keeps every technology the talks name, whatever the filter.
      expect(found.technologies, technology).toEqual(['Azure', 'Terraform']);
    }
    const none = parse(
      await handlers.listRecords(request({ source: 'speaking', query: { technology: 'Docker' } }), context())
    );
    expect(none.rows).toEqual([]);
  });

  it('passes the search text, the technology and the limit from the query', async () => {
    const store = fakeStore();
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    const searched = parse(
      await handlers.listRecords(request({ source: 'speaking', query: { q: 'another' } }), context())
    );
    expect(searched.rows.map((row) => row.id)).toEqual(['event-102']);
    const limited = parse(
      await handlers.listRecords(request({ source: 'speaking', query: { limit: '1' } }), context())
    );
    expect(limited.rows).toHaveLength(1);
    expect(limited.total).toBe(2);
    const filtered = parse(
      await handlers.listRecords(
        request({ source: 'content', query: { technology: 'example cloud' } }),
        context()
      )
    );
    // Only the piece visitors can open; the draft is never answered.
    expect(filtered.rows.map((row) => row.id)).toEqual(['live-1']);
    expect(filtered.technologies).toEqual(['Example Cloud']);
  });

  it('asks for the role the source names, and refuses a role below it before reading anything', async () => {
    for (const source of RECORD_SOURCES) {
      const store = fakeStore();
      const guard = guardAs('viewer');
      const handlers = createRecordSourceHandlers({ guard, store });
      const response = await handlers.listRecords(request({ source: source.id }), context());
      expect(guard.requireRole, source.id).toHaveBeenCalledWith(expect.anything(), source.minRole);
      expect(response.status, source.id).toBe(403);
      expect(store.queryDocs, source.id).not.toHaveBeenCalled();
    }
  });

  it('answers 404 for an unknown source, but only after the role check', async () => {
    const store = fakeStore();
    const signedIn = guardAs('editor');
    const handlers = createRecordSourceHandlers({ guard: signedIn, store });
    for (const source of ['workshops', 'Speaking', 'constructor', undefined]) {
      const response = await handlers.listRecords(request({ source }), context());
      expect(response.status, String(source)).toBe(404);
      expect(parse(response).code).toBe('UNKNOWN_SOURCE');
    }
    expect(signedIn.requireRole).toHaveBeenCalledTimes(4);
    expect(store.queryDocs).not.toHaveBeenCalled();

    // Someone below every source's role is refused, not told which names exist.
    const refused = createRecordSourceHandlers({ guard: guardAs('viewer'), store });
    expect((await refused.listRecords(request({ source: 'workshops' }), context())).status).toBe(403);
  });

  it('answers 400 with its own sentence for an option that is not usable', async () => {
    const store = fakeStore();
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    const tooLong = await handlers.listRecords(
      request({ source: 'speaking', query: { q: 'x'.repeat(101) } }),
      context()
    );
    expect(tooLong.status).toBe(400);
    expect(parse(tooLong)).toEqual({
      success: false,
      code: 'INVALID',
      error: 'q must be 100 characters or fewer',
    });
    const badLimit = await handlers.listRecords(
      request({ source: 'speaking', query: { limit: 'many' } }),
      context()
    );
    expect(badLimit.status).toBe(400);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('answers a fixed sentence when the read fails, and logs the error’s code, never its text', async () => {
    const failure = Object.assign(new Error('secret-container-name at 10.0.0.4 refused event-101'), {
      code: 'ECONNRESET',
    });
    const store = fakeStore({ failWith: failure });
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    const ctx = context();
    const response = await handlers.listRecords(request({ source: 'speaking' }), ctx);
    expect(response.status).toBe(500);
    expect(parse(response)).toEqual({ success: false, error: 'Failed to list records' });
    expect(response.body).not.toContain('secret-container-name');
    expect(ctx.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(ctx.error.mock.calls[0]);
    expect(logged).toContain('ECONNRESET');
    expect(logged).not.toContain('secret-container-name');
    expect(logged).not.toContain('event-101');
  });
});

/**
 * Records that hold everything an extra field could be read from: a summary
 * in each spelling, an exam code, and the two links a certification stores.
 */
const FULL_ROWS = {
  speakerevents: [
    {
      id: 'event-101',
      eventName: 'Example Talk',
      date: '2026-08-14',
      technologies: ['Azure', 'Terraform'],
      eventUrl: 'https://example.com/talk',
    },
    { id: 'event-102', eventName: 'Another Example Talk', date: '2026-09-01' },
  ],
  certifications: [
    {
      id: 'cert-1',
      name: 'Example Certification',
      issueDate: '2026-01-10',
      issuer: 'Example Issuer',
      code: 'EX-100',
      verifyUrl: 'https://example.com/verify',
      learnUrl: 'https://example.com/learn',
    },
    { id: 'cert-2', name: 'Example Certification Two', vendor: 'Example Vendor' },
  ],
  content: [
    {
      id: 'live-1',
      title: 'Example live piece',
      Live: true,
      contentStatus: 'published',
      publishedAt: '2026-11-01T00:00:00.000Z',
      cloudProvider: 'Example Cloud',
      publishedUrl: 'https://example.com/piece',
      Summary: 'An example summary.',
      summary: 'A second example summary.',
    },
    {
      id: 'live-2',
      title: 'Another live piece',
      Live: true,
      contentStatus: 'published',
      publishedAt: '2026-10-01T00:00:00.000Z',
      summary: 'Only the newer field.',
    },
    { id: 'draft-1', title: 'Example draft', Live: false, contentStatus: 'drafting', Summary: 'A draft summary.' },
  ],
};

describe('the answer to a caller that asks for no extra field (#1984)', () => {
  // The exact text the route answered for these records before extra fields
  // existed, captured from the code as it was then. A website built before
  // this change asks for none, so this text must never change: not a field
  // more, not a field less, not another order.
  const BEFORE = {
    speaking:
      '{"success":true,"rows":[{"id":"event-102","title":"Another Example Talk","date":"2026-09-01","url":null,"technology":"","technologies":[]},{"id":"event-101","title":"Example Talk","date":"2026-08-14","url":"https://example.com/talk","technology":"Azure","technologies":["Azure","Terraform"]}],"total":2,"technologies":["Azure","Terraform"]}',
    certifications:
      '{"success":true,"rows":[{"id":"cert-1","title":"Example Certification","date":"2026-01-10","url":"https://example.com/verify","technology":"Example Issuer"},{"id":"cert-2","title":"Example Certification Two","date":null,"url":null,"technology":"Example Vendor"}],"total":2,"technologies":["Example Issuer","Example Vendor"]}',
    content:
      '{"success":true,"rows":[{"id":"live-1","title":"Example live piece","date":"2026-11-01","url":"https://example.com/piece","technology":"Example Cloud"},{"id":"live-2","title":"Another live piece","date":"2026-10-01","url":null,"technology":""}],"total":2,"technologies":["Example Cloud"]}',
  };
  const BEFORE_SEARCHED = {
    speaking:
      '{"success":true,"rows":[{"id":"event-102","title":"Another Example Talk","date":"2026-09-01","url":null,"technology":"","technologies":[]}],"total":2,"technologies":["Azure","Terraform"]}',
    certifications:
      '{"success":true,"rows":[{"id":"cert-1","title":"Example Certification","date":"2026-01-10","url":"https://example.com/verify","technology":"Example Issuer"}],"total":2,"technologies":["Example Issuer","Example Vendor"]}',
    content:
      '{"success":true,"rows":[{"id":"live-1","title":"Example live piece","date":"2026-11-01","url":"https://example.com/piece","technology":"Example Cloud"}],"total":1,"technologies":["Example Cloud"]}',
  };
  const handlers = () =>
    createRecordSourceHandlers({ guard: guardAs('editor'), store: fakeStore({ rows: FULL_ROWS }) });
  // The sources that existed then, which are the ones with a text to hold
  // to. A source added since (the stored recordings) has no "before".
  const THEN = RECORD_SOURCES.filter((source) => Object.hasOwn(BEFORE, source.id));

  it('covers the three sources that existed before extra fields did', () => {
    expect(THEN.map((source) => source.id)).toEqual(['speaking', 'certifications', 'content']);
    expect(Object.keys(BEFORE_SEARCHED)).toEqual(Object.keys(BEFORE));
  });

  it('is, character for character, what it was before extra fields existed', async () => {
    for (const source of THEN) {
      const response = await handlers().listRecords(request({ source: source.id }), context());
      expect(response.status, source.id).toBe(200);
      expect(response.body, source.id).toBe(BEFORE[source.id]);
    }
  });

  it('is the same for a search and a limit, which still look at titles only', async () => {
    for (const source of THEN) {
      const response = await handlers().listRecords(
        request({ source: source.id, query: { q: 'example', limit: '1' } }),
        context()
      );
      expect(response.body, source.id).toBe(BEFORE_SEARCHED[source.id]);
    }
  });

  it('reads from the database with the query from before extra fields, which selects no summary', async () => {
    const store = fakeStore({ rows: FULL_ROWS });
    const asked = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    await asked.listRecords(request({ source: 'content' }), context());
    await asked.listRecords(request({ source: 'content', query: { q: 'example', fields: 'examCode' } }), context());
    expect(store.queryDocs.mock.calls).toEqual([
      ['content', LIVE_CONTENT_QUERY, []],
      ['content', LIVE_CONTENT_QUERY, []],
    ]);
    expect(LIVE_CONTENT_QUERY).not.toMatch(/summary/i);
  });

  it('is the same when `fields` is empty, or names nothing the source has', async () => {
    for (const source of THEN) {
      const others = RECORD_SOURCES.filter((other) => other.id !== source.id).flatMap((other) => other.fields);
      // `learnUrl` and `transcript` are stored fields that no source offers.
      for (const fields of ['', ' , ', 'learnUrl,transcript,constructor', others.join(',')]) {
        const response = await handlers().listRecords(request({ source: source.id, query: { fields } }), context());
        expect(response.body, `${source.id} ${fields}`).toBe(BEFORE[source.id]);
      }
    }
  });
});

describe('GET cms/records/{source}?fields=, the extra fields a form asks for (#1984)', () => {
  const handlers = () =>
    createRecordSourceHandlers({ guard: guardAs('editor'), store: fakeStore({ rows: FULL_ROWS }) });

  it('answers a live piece’s summary after the row’s own fields', async () => {
    const response = await handlers().listRecords(
      request({ source: 'content', query: { fields: 'summary' } }),
      context()
    );
    expect(response.status).toBe(200);
    expect(parse(response)).toEqual({
      success: true,
      rows: [
        {
          id: 'live-1',
          title: 'Example live piece',
          date: '2026-11-01',
          url: 'https://example.com/piece',
          technology: 'Example Cloud',
          summary: 'An example summary.',
        },
        {
          id: 'live-2',
          title: 'Another live piece',
          date: '2026-10-01',
          url: null,
          technology: '',
          summary: 'Only the newer field.',
        },
      ],
      total: 2,
      technologies: ['Example Cloud'],
    });
    // The draft is no row, so its summary is nowhere in the answer.
    expect(response.body).not.toContain('A draft summary.');
  });

  it('finds a live piece by a word in its summary, for a caller that asked for the summary', async () => {
    const found = parse(
      await handlers().listRecords(request({ source: 'content', query: { q: 'NEWER', fields: 'summary' } }), context())
    );
    expect(found.rows.map((row) => row.id)).toEqual(['live-2']);
    const notAsked = parse(await handlers().listRecords(request({ source: 'content', query: { q: 'newer' } }), context()));
    expect(notAsked.rows).toEqual([]);
  });

  it('answers a certification’s study guide link beside its exam code, when both are asked for', async () => {
    const rows = {
      ...FULL_ROWS,
      certifications: [
        { ...FULL_ROWS.certifications[0], studyGuideUrl: ' https://example.com/study-guide ' },
        // Saved before the field existed, and one holding a link the study guide run would refuse.
        FULL_ROWS.certifications[1],
        { id: 'cert-3', name: 'Example Certification Three', studyGuideUrl: 'http://example.com/plain' },
      ],
    };
    const handlers = createRecordSourceHandlers({ guard: guardAs('editor'), store: fakeStore({ rows }) });
    const response = await handlers.listRecords(
      request({ source: 'certifications', query: { fields: 'examCode,studyGuideUrl' } }),
      context()
    );
    expect(parse(response).rows).toEqual([
      {
        id: 'cert-1',
        title: 'Example Certification',
        date: '2026-01-10',
        // The row's own link is still the verify link.
        url: 'https://example.com/verify',
        technology: 'Example Issuer',
        examCode: 'EX-100',
        studyGuideUrl: 'https://example.com/study-guide',
      },
      {
        id: 'cert-2',
        title: 'Example Certification Two',
        date: null,
        url: null,
        technology: 'Example Vendor',
        examCode: '',
        studyGuideUrl: '',
      },
      {
        id: 'cert-3',
        title: 'Example Certification Three',
        date: null,
        url: null,
        technology: '',
        examCode: '',
        studyGuideUrl: '',
      },
    ]);
    // The provider's page is never sent, and neither is the refused link.
    expect(response.body).not.toContain('https://example.com/learn');
    expect(response.body).not.toContain('http://example.com/plain');
    // Asked for by itself, the link follows the row's own fields.
    const alone = parse(
      await handlers.listRecords(request({ source: 'certifications', query: { fields: 'studyGuideUrl' } }), context())
    );
    expect(Object.keys(alone.rows[0])).toEqual(['id', 'title', 'date', 'url', 'technology', 'studyGuideUrl']);
  });

  it('answers a certification’s exam code, and still no link but the verify link', async () => {
    const response = await handlers().listRecords(
      request({ source: 'certifications', query: { fields: 'examCode' } }),
      context()
    );
    expect(parse(response).rows).toEqual([
      {
        id: 'cert-1',
        title: 'Example Certification',
        date: '2026-01-10',
        url: 'https://example.com/verify',
        technology: 'Example Issuer',
        examCode: 'EX-100',
      },
      {
        id: 'cert-2',
        title: 'Example Certification Two',
        date: null,
        url: null,
        technology: 'Example Vendor',
        examCode: '',
      },
    ]);
    expect(response.body).not.toContain('https://example.com/learn');
  });

  it('reads the summary from the database only for this request, with the query that selects it', async () => {
    const store = fakeStore({ rows: FULL_ROWS });
    const asked = createRecordSourceHandlers({ guard: guardAs('editor'), store });
    await asked.listRecords(request({ source: 'content', query: { fields: 'summary' } }), context());
    expect(store.queryDocs.mock.calls).toEqual([['content', LIVE_CONTENT_QUERY_WITH_SUMMARY, []]]);
  });

  it('reads only the first `fields`, and the first `q`, when the address carries one twice', async () => {
    // The address is read with the host's `query.get`, which answers the first value of a repeated name.
    const twice = (pairs) => handlers().listRecords(request({ source: 'content', query: pairs }), context());
    const summaryFirst = parse(await twice([['fields', 'summary'], ['fields', 'examCode']]));
    expect(summaryFirst.rows[0]).toHaveProperty('summary');
    const summarySecond = parse(await twice([['fields', 'examCode'], ['fields', 'summary']]));
    expect(summarySecond.rows[0]).not.toHaveProperty('summary');
    const searched = parse(await twice([['q', 'another'], ['q', 'example']]));
    expect(searched.rows.map((row) => row.id)).toEqual(['live-2']);
  });

  it('answers 400 with its own sentence for a list of names that is too long', async () => {
    const store = fakeStore({ rows: FULL_ROWS });
    const response = await createRecordSourceHandlers({ guard: guardAs('editor'), store }).listRecords(
      request({ source: 'content', query: { fields: 'x'.repeat(101) } }),
      context()
    );
    expect(response.status).toBe(400);
    expect(parse(response)).toEqual({
      success: false,
      code: 'INVALID',
      error: 'fields must be 100 characters or fewer',
    });
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('a failed read, with the host’s real invocation context', () => {
  // The Functions host hands every handler an InvocationContext. Its log
  // methods read private state, so one taken off the context and called on
  // its own throws. A plain `{ error: vi.fn() }` cannot show that, which is
  // why these tests build the real thing from the installed package.
  const realContext = (lines) =>
    new InvocationContext({
      invocationId: 'inv-example',
      functionName: 'cmsRecordSource',
      logHandler: (level, ...args) => lines.push([level, ...args]),
    });

  it('proves the fault this guards against: the context’s `error`, taken off it, throws', () => {
    const detached = realContext([]).error;
    expect(() => detached('x')).toThrow();
  });

  it('still answers the fixed 500 and logs the error’s code, and nothing throws', async () => {
    const lines = [];
    const failure = Object.assign(new Error('secret-container-name refused event-101'), { code: 'ECONNRESET' });
    const handlers = createRecordSourceHandlers({
      guard: guardAs('editor'),
      store: fakeStore({ failWith: failure }),
    });
    const response = await handlers.listRecords(request({ source: 'speaking' }), realContext(lines));
    expect(response.status).toBe(500);
    expect(parse(response)).toEqual({ success: false, error: 'Failed to list records' });
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toBe('error');
    const logged = JSON.stringify(lines[0]);
    expect(logged).toContain('list records failed:');
    expect(logged).toContain('ECONNRESET');
    expect(logged).not.toContain('secret-container-name');
    expect(logged).not.toContain('event-101');
  });

  it('falls back to the handlers’ own logger when the context has no `error`, called on that logger', async () => {
    const seen = [];
    // A logger whose method needs its own object, as the host's context does.
    const log = {
      lines: seen,
      error(...args) {
        this.lines.push(args);
      },
    };
    const handlers = createRecordSourceHandlers({
      guard: guardAs('editor'),
      store: fakeStore({ failWith: new Error('boom') }),
      log,
    });
    for (const context of [undefined, null, {}, { error: 'not a function' }]) {
      const response = await handlers.listRecords(request({ source: 'speaking' }), context);
      expect(response.status).toBe(500);
    }
    expect(seen).toHaveLength(4);
  });
});

describe('an agent key on GET cms/records/{source}', () => {
  /**
   * The real key guard around a role guard, with a key whose record has
   * these switches. `rows` replaces the records the store answers.
   */
  function keyed(switches, rows = null) {
    const record = { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } };
    const roleGuard = { requireRole: vi.fn(), requireUser: vi.fn() };
    const audits = [];
    const guard = withAgentAccess(roleGuard, {
      agentGuard: { authenticate: vi.fn(async () => ({ record, user: AGENT_USER, error: null })) },
      auditDenial: (entry) => audits.push(entry),
      env: {},
    });
    return { guard, store: fakeStore({ keyRecord: record, rows }), audits };
  }

  it('lists a source whose switch is on', async () => {
    const { guard, store } = keyed({ 'admin.spotlight': true, 'admin.pipeline': true });
    const handlers = createRecordSourceHandlers({ guard, store });
    for (const source of ['speaking', 'certifications', 'content']) {
      const response = await handlers.listRecords(request({ source, key: SECRET }), context());
      expect(response.status, source).toBe(200);
    }
  });

  it('is refused a source whose switch is off, with nothing read and a denial row that names no source', async () => {
    const { guard, store, audits } = keyed({ 'admin.spotlight': true, 'admin.pipeline': false });
    const handlers = createRecordSourceHandlers({ guard, store });
    const response = await handlers.listRecords(request({ source: 'content', key: SECRET }), context());
    expect(response.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(audits).toEqual([
      expect.objectContaining({
        reason: 'section-off',
        section: 'admin.pipeline',
        method: 'GET',
        route: 'cms/records/{source}',
      }),
    ]);
    // The other switch still opens its own sources.
    const talks = await handlers.listRecords(request({ source: 'speaking', key: SECRET }), context());
    expect(talks.status).toBe(200);
  });

  it('is refused each source by that source’s own switch, read from the list of sources', async () => {
    for (const source of KEYED_SOURCES) {
      const { guard, store } = keyed({ [source.agentSection]: false });
      const handlers = createRecordSourceHandlers({ guard, store });
      const response = await handlers.listRecords(request({ source: source.id, key: SECRET }), context());
      expect(response.status, source.id).toBe(403);
      expect(store.queryDocs, source.id).not.toHaveBeenCalled();
    }
  });

  it('is judged by the handler on the source name the handler read, when the address says another', async () => {
    // Spotlight on, Pipeline off. The address names `speaking`, which the
    // route table opens for this key. The host hands the handler `content`.
    // The two never differ on the real host as far as is known; if they ever
    // did, the handler's own check must decide, on the name it acts on.
    const { guard, store, audits } = keyed({ 'admin.spotlight': true, 'admin.pipeline': false });
    const auditDenial = vi.fn();
    const handlers = createRecordSourceHandlers({ guard, store, auditDenial });
    const response = await handlers.listRecords(
      request({ source: 'content', addressSource: 'speaking', key: SECRET }),
      context()
    );
    // The table let the request through (it saw `speaking`) ...
    expect(audits).toEqual([]);
    // ... and the handler refused it for `content`, reading nothing.
    expect(response.status).toBe(403);
    expect(parse(response)).toEqual({ success: false, error: 'This key may not read that source.' });
    expect(auditDenial).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'section-off', section: 'admin.pipeline', route: 'cms/records/{source}' })
    );
    expect(store.queryDocs).not.toHaveBeenCalled();

    // The other way round: the address names `content` and the table itself refuses.
    const tableRefused = await handlers.listRecords(
      request({ source: 'speaking', addressSource: 'content', key: SECRET }),
      context()
    );
    expect(tableRefused.status).toBe(403);
    expect(audits.at(-1)).toMatchObject({ reason: 'section-off', section: 'admin.pipeline' });
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  describe('asking for an extra field (#1984)', () => {
    // Every test here reads records that hold each extra field (FULL_ROWS).
    const ask = (handlers, source, fields) =>
      handlers.listRecords(request({ source, key: SECRET, query: { fields } }), context());

    it('is refused the field with the source, by the same switch, with nothing read', async () => {
      for (const source of RECORD_SOURCES.filter((entry) => entry.fields.length > 0)) {
        const { guard, store, audits } = keyed({ [source.agentSection]: false }, FULL_ROWS);
        const handlers = createRecordSourceHandlers({ guard, store });
        const response = await ask(handlers, source.id, source.fields.join(','));
        expect(response.status, source.id).toBe(403);
        expect(store.queryDocs, source.id).not.toHaveBeenCalled();
        expect(audits.at(-1), source.id).toMatchObject({ reason: 'section-off', section: source.agentSection });
        for (const text of ['An example summary.', 'Only the newer field.', 'EX-100']) {
          expect(response.body, source.id).not.toContain(text);
        }
      }
    });

    it('cannot reach another Page’s field through a source its switch does open', async () => {
      // Spotlight on, Pipeline off: certifications may be read, live pieces may not.
      const { guard, store } = keyed({ 'admin.spotlight': true, 'admin.pipeline': false }, FULL_ROWS);
      const handlers = createRecordSourceHandlers({ guard, store });
      for (const source of ['certifications', 'speaking']) {
        const response = await ask(handlers, source, 'summary,examCode');
        expect(response.status, source).toBe(200);
        for (const row of parse(response).rows) expect(row, source).not.toHaveProperty('summary');
        expect(response.body, source).not.toContain('summary');
      }
      // Only the one store read each of those two sources needs: never the content container.
      expect(store.queryDocs.mock.calls.map(([container]) => container)).toEqual(['certifications', 'speakerevents']);
      // And asking the live pieces themselves is still refused.
      expect((await ask(handlers, 'content', 'summary')).status).toBe(403);
    });

    it('is refused by the handler’s own check too, if the route table ever let the key through', async () => {
      const lax = { requireRole: vi.fn(async () => ({ user: AGENT_USER, role: 'editor', error: null })) };
      const off = { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), 'admin.pipeline': false } };
      const store = fakeStore({ keyRecord: off, rows: FULL_ROWS });
      const handlers = createRecordSourceHandlers({ guard: lax, store });
      const response = await handlers.listRecords(request({ source: 'content', query: { fields: 'summary' } }), context());
      expect(response.status).toBe(403);
      expect(response.body).not.toContain('An example summary.');
      expect(store.queryDocs).not.toHaveBeenCalled();
    });

    it('gets the field of a source whose switch is on, the same answer a person gets', async () => {
      const { guard, store } = keyed({ 'admin.spotlight': true, 'admin.pipeline': true }, FULL_ROWS);
      const asKey = createRecordSourceHandlers({ guard, store });
      const asPerson = createRecordSourceHandlers({ guard: guardAs('editor'), store: fakeStore({ rows: FULL_ROWS }) });
      for (const source of KEYED_SOURCES) {
        const fields = source.fields.join(',');
        const key = await ask(asKey, source.id, fields);
        const person = await asPerson.listRecords(request({ source: source.id, query: { fields } }), context());
        expect(key.status, source.id).toBe(200);
        expect(key.body, source.id).toBe(person.body);
      }
    });
  });

  it('is refused a name that is not a source, as a route it may not call', async () => {
    const { guard, store, audits } = keyed({});
    const handlers = createRecordSourceHandlers({ guard, store });
    const response = await handlers.listRecords(request({ source: 'workshops', key: SECRET }), context());
    expect(response.status).toBe(403);
    expect(audits[0]).toMatchObject({ reason: 'route-not-allowed' });
  });

  it('is refused by the handler too, from the key’s own record, if the route table ever let it through', async () => {
    // A guard that lets the key through whatever its switches say, as a
    // mistake in the route table would.
    const lax = { requireRole: vi.fn(async () => ({ user: AGENT_USER, role: 'editor', error: null })) };
    const off = { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), 'admin.pipeline': false } };
    const store = fakeStore({ keyRecord: off });
    const auditDenial = vi.fn();
    const handlers = createRecordSourceHandlers({ guard: lax, store, auditDenial });
    const refused = await handlers.listRecords(request({ source: 'content' }), context());
    expect(refused.status).toBe(403);
    expect(parse(refused)).toEqual({ success: false, error: 'This key may not read that source.' });
    expect(store.queryDocs).not.toHaveBeenCalled();
    // Written down as the route table's own refusal would be: the route as a template, the switch that was off.
    expect(auditDenial).toHaveBeenCalledTimes(1);
    expect(auditDenial).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'agent-content-denial',
        agent: 'koda',
        reason: 'section-off',
        section: 'admin.pipeline',
        method: 'GET',
        route: 'cms/records/{source}',
      })
    );
    // The same key still lists a source whose switch is on.
    expect((await handlers.listRecords(request({ source: 'speaking' }), context())).status).toBe(200);

    // A key whose record cannot be found has no switches on at all.
    const noRecord = createRecordSourceHandlers({ guard: lax, store: fakeStore() });
    expect((await noRecord.listRecords(request({ source: 'speaking' }), context())).status).toBe(403);
  });
});

describe('GET cms/records/recordings, the stored recordings a form can pick from (#1984)', () => {
  const TRANSCRIPT = 'Speaker 1: example words that no picker row may carry.';
  /**
   * Stored recordings as the database holds them, whole. The real query
   * selects three small fields; the store here answers whole records on
   * purpose, to show that nothing but a row's own fields leaves the route
   * even then.
   */
  const RECORDINGS = [
    {
      id: 'rec-1',
      title: 'Example Recording',
      createdAt: '2026-11-12T09:30:00.000Z',
      status: 'new',
      transcript: TRANSCRIPT,
      segments: [{ speaker: 'Speaker 1', text: 'example words' }],
      summary: 'Example words, summed up.',
    },
    { id: 'rec-2', title: 'Another Example Recording', createdAt: '2026-10-01T08:00:00.000Z', transcript: 'Other words.' },
  ];
  const stored = () => fakeStore({ rows: { recordings: RECORDINGS } });
  const asEditor = (store = stored()) => createRecordSourceHandlers({ guard: guardAs('editor'), store });

  it('answers each recording as its title and the day it was stored, with no link and no technology', async () => {
    const store = stored();
    const response = await asEditor(store).listRecords(request({ source: 'recordings' }), context());
    expect(response.status).toBe(200);
    expect(parse(response)).toEqual({
      success: true,
      rows: [
        { id: 'rec-1', title: 'Example Recording', date: '2026-11-12', url: null, technology: '' },
        { id: 'rec-2', title: 'Another Example Recording', date: '2026-10-01', url: null, technology: '' },
      ],
      total: 2,
      // A source whose rows name no technology offers none to filter by.
      technologies: [],
    });
    // Read with the query that tests "has a transcript" in the database and selects no transcript.
    expect(store.queryDocs.mock.calls).toEqual([['recordings', PICKABLE_RECORDINGS_QUERY, []]]);
  });

  it('never answers a transcript, or a part of one, whatever is asked for', async () => {
    const asks = [
      {},
      { fields: 'transcript' },
      { fields: 'transcript,segments,summary,text' },
      { q: 'example', fields: 'transcript' },
      { limit: '200' },
    ];
    for (const query of asks) {
      const response = await asEditor().listRecords(request({ source: 'recordings', query }), context());
      expect(response.status, JSON.stringify(query)).toBe(200);
      for (const kept of ['example words', 'Other words', 'summed up', 'Speaker 1', 'transcript', 'segments']) {
        expect(response.body, `${JSON.stringify(query)} ${kept}`).not.toContain(kept);
      }
      for (const row of parse(response).rows) {
        expect(Object.keys(row), JSON.stringify(query)).toEqual(['id', 'title', 'date', 'url', 'technology']);
      }
    }
  });

  it('lists an archived recording that has a transcript, like any other', async () => {
    const rows = { recordings: [...RECORDINGS, { id: 'rec-3', title: 'Example Archived Recording', status: 'archived', createdAt: '2026-09-01T00:00:00.000Z', transcript: 'Words.' }] };
    const response = await asEditor(fakeStore({ rows })).listRecords(request({ source: 'recordings' }), context());
    expect(parse(response).rows.map((row) => row.id)).toEqual(['rec-1', 'rec-2', 'rec-3']);
    expect(parse(response).rows[2]).toEqual({
      id: 'rec-3',
      title: 'Example Archived Recording',
      date: '2026-09-01',
      url: null,
      technology: '',
    });
  });

  it('searches titles only: a word that is only in a transcript finds nothing', async () => {
    const byTitle = parse(await asEditor().listRecords(request({ source: 'recordings', query: { q: 'another' } }), context()));
    expect(byTitle.rows.map((row) => row.id)).toEqual(['rec-2']);
    for (const query of [{ q: 'words' }, { q: 'words', fields: 'transcript' }, { q: 'summed' }]) {
      const found = parse(await asEditor().listRecords(request({ source: 'recordings', query }), context()));
      expect(found.rows, JSON.stringify(query)).toEqual([]);
      expect(found.total, JSON.stringify(query)).toBe(0);
    }
  });

  it('asks for the editor role, the role the Recording Hub asks for', async () => {
    const store = stored();
    const guard = guardAs('viewer');
    const response = await createRecordSourceHandlers({ guard, store }).listRecords(
      request({ source: 'recordings' }),
      context()
    );
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(response.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  describe('and an agent key', () => {
    /** The real key guard, with a key whose record has these switches. */
    function keyed(switches) {
      const record = { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } };
      const audits = [];
      const guard = withAgentAccess(
        { requireRole: vi.fn(), requireUser: vi.fn() },
        {
          agentGuard: { authenticate: vi.fn(async () => ({ record, user: AGENT_USER, error: null })) },
          auditDenial: (entry) => audits.push(entry),
          env: {},
        }
      );
      return { guard, store: fakeStore({ keyRecord: record, rows: { recordings: RECORDINGS } }), audits, record };
    }
    const EVERY_SWITCH_ON = Object.fromEntries(CAPABILITY_IDS.map((id) => [id, true]));
    const EVERY_SWITCH_OFF = Object.fromEntries(CAPABILITY_IDS.map((id) => [id, false]));

    it('is refused the list whatever its switches, with nothing read and a denial row that names no switch', async () => {
      for (const switches of [EVERY_SWITCH_ON, {}, EVERY_SWITCH_OFF]) {
        const { guard, store, audits } = keyed(switches);
        const handlers = createRecordSourceHandlers({ guard, store });
        for (const query of [{}, { fields: 'transcript' }, { q: 'example' }]) {
          const response = await handlers.listRecords(request({ source: 'recordings', key: SECRET, query }), context());
          expect(response.status).toBe(403);
          expect(response.body).not.toContain('Example Recording');
          expect(response.body).not.toContain('example words');
        }
        expect(store.queryDocs).not.toHaveBeenCalled();
        expect(audits).toHaveLength(3);
        for (const row of audits) {
          expect(row).toMatchObject({ reason: 'route-not-allowed', method: 'GET', route: 'cms/records/{source}' });
          expect(row).not.toHaveProperty('section');
        }
      }
    });

    it('still lists the sources its switches do open, exactly as before', async () => {
      const { guard, store } = keyed({ 'admin.spotlight': true, 'admin.pipeline': true });
      const handlers = createRecordSourceHandlers({ guard, store });
      for (const source of KEYED_SOURCES) {
        const response = await handlers.listRecords(request({ source: source.id, key: SECRET }), context());
        expect(response.status, source.id).toBe(200);
      }
    });

    it('is refused by the handler’s own check too, if the route table ever let the key through', async () => {
      // A guard that lets the key through whatever the table says, as a mistake in the table would.
      const lax = { requireRole: vi.fn(async () => ({ user: AGENT_USER, role: 'editor', error: null })) };
      const record = { id: 'agent_content_key:koda', capabilities: EVERY_SWITCH_ON };
      const store = fakeStore({ keyRecord: record, rows: { recordings: RECORDINGS } });
      const auditDenial = vi.fn();
      const handlers = createRecordSourceHandlers({ guard: lax, store, auditDenial });
      const response = await handlers.listRecords(request({ source: 'recordings' }), context());
      expect(response.status).toBe(403);
      expect(parse(response)).toEqual({ success: false, error: 'This key may not read that source.' });
      expect(store.queryDocs).not.toHaveBeenCalled();
      // No switch could have opened it, so no record is read and none is named.
      expect(store.readDoc).not.toHaveBeenCalled();
      expect(auditDenial).toHaveBeenCalledTimes(1);
      expect(auditDenial).toHaveBeenCalledWith({
        kind: 'agent-content-denial',
        agent: 'koda',
        outcome: 'denied',
        reason: 'route-not-allowed',
        surface: 'admin',
        method: 'GET',
        route: 'cms/records/{source}',
      });
    });
  });
});
