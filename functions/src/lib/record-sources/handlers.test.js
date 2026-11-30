/**
 * The route that lists a record source, `GET cms/records/{source}`
 * (handlers.js). What must hold: a role below the source's own is refused;
 * an agent key (an API key an outside agent uses) is refused a source whose
 * switch is off, both by the key guard's route table and by the handler
 * itself; an unknown source is a 404 only for someone signed in; and a
 * failure answers a fixed sentence, never the error's own text.
 */
import { describe, it, expect, vi } from 'vitest';
import { InvocationContext } from '@azure/functions';
import { withAgentAccess } from '../agent-content/admin-access.js';
import { AGENT_USER, defaultCapabilities, generateKey } from '../agent-content/keys.js';
import { createRecordSourceHandlers } from './handlers.js';
import { RECORD_SOURCES } from './sources.js';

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
function fakeStore({ keyRecord = null, failWith = null } = {}) {
  const rows = { speakerevents: TALKS, certifications: CERTIFICATIONS, content: PIECES };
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
    for (const source of ['labs', 'Speaking', 'constructor', undefined]) {
      const response = await handlers.listRecords(request({ source }), context());
      expect(response.status, String(source)).toBe(404);
      expect(parse(response).code).toBe('UNKNOWN_SOURCE');
    }
    expect(signedIn.requireRole).toHaveBeenCalledTimes(4);
    expect(store.queryDocs).not.toHaveBeenCalled();

    // Someone below every source's role is refused, not told which names exist.
    const refused = createRecordSourceHandlers({ guard: guardAs('viewer'), store });
    expect((await refused.listRecords(request({ source: 'labs' }), context())).status).toBe(403);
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
  /** The real key guard around a role guard, with a key whose record has these switches. */
  function keyed(switches) {
    const record = { id: 'agent_content_key:koda', capabilities: { ...defaultCapabilities(), ...switches } };
    const roleGuard = { requireRole: vi.fn(), requireUser: vi.fn() };
    const audits = [];
    const guard = withAgentAccess(roleGuard, {
      agentGuard: { authenticate: vi.fn(async () => ({ record, user: AGENT_USER, error: null })) },
      auditDenial: (entry) => audits.push(entry),
      env: {},
    });
    return { guard, store: fakeStore({ keyRecord: record }), audits };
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
    for (const source of RECORD_SOURCES) {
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

  it('is refused a name that is not a source, as a route it may not call', async () => {
    const { guard, store, audits } = keyed({});
    const handlers = createRecordSourceHandlers({ guard, store });
    const response = await handlers.listRecords(request({ source: 'labs', key: SECRET }), context());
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
