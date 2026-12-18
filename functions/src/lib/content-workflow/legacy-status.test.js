/**
 * The clean-up for the old `Status` label on published pieces
 * (legacy-status.js): a dry run writes nothing, an apply removes that one
 * field under the version it read, a piece that changed in between is
 * skipped, a second apply finds nothing, and only a signed-in publisher or
 * above may run it.
 */
import { describe, it, expect, vi } from 'vitest';
import { createContentWorkflowHandlers } from '../content-workflow.js';
import { POLICY } from '../agent-content/admin-access.js';
import {
  LEGACY_STATUS_AUDIT_ACTION,
  LEGACY_STATUS_CLEANUP_MAX,
  LEGACY_STATUS_CLEANUP_ROLE,
  LEGACY_STATUS_QUERY,
  LEGACY_STATUS_READ_WINDOW,
  PUBLISHED_READ_WINDOW,
  PUBLISHED_ROWS_QUERY,
  REMOVED_VALUE_MAX,
  carriesStaleLabel,
} from './legacy-status.js';

const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
const NOW = new Date('2026-12-17T10:00:00.000Z');
const USER = { oid: 'u1', email: 'publisher@example.com' };

const LEVEL = { viewer: 1, editor: 2, publisher: 3, super_admin: 4 };
/** A guard that answers as `role`, and refuses a route that asks for more. */
const guardAs = (role, user = USER) => ({
  requireRole: vi.fn(async (_request, required) =>
    LEVEL[role] >= LEVEL[required]
      ? { user, role, error: null }
      : { user: null, role: null, error: { status: 403, body: '{"error":"Forbidden"}' } }
  ),
});

const makeRequest = ({ body = {}, query = {} } = {}) => ({
  method: 'POST',
  headers: { get: () => 'vitest' },
  query: { get: (key) => query[key] ?? null },
  json: async () => body,
});

const parse = (res) => JSON.parse(res.body);

const precondition = () => Object.assign(new Error('changed'), { code: 412 });

/**
 * A content container in memory. The query answers what the two queries
 * ask for (the labelled pieces, or the public ones to count), `patchDoc`
 * honours `ifMatch` and deletes a field sent as `undefined`, as the real
 * store does.
 */
function memStore(docs) {
  const content = new Map(docs.map((doc) => [doc.id, { ...doc }]));
  const audit = [];
  const isPublic = (doc) => doc.Live === true || doc.Status === 'Live' || doc.contentStatus === 'published';
  const store = {
    content,
    audit,
    queryDocs: vi.fn(async (container, query) => {
      expect(container).toBe('content');
      const rows = [...content.values()].filter((doc) => isPublic(doc) && !doc.softDeletedAt);
      if (query === PUBLISHED_ROWS_QUERY) return rows.map((doc) => ({ ...doc }));
      expect(query).toBe(LEGACY_STATUS_QUERY);
      return rows
        .filter((doc) => typeof doc.Status === 'string' && doc.Status !== 'Live')
        .slice(0, LEGACY_STATUS_READ_WINDOW + 1)
        .map((doc) => ({ ...doc }));
    }),
    patchDoc: vi.fn(async (container, id, updates, options = {}) => {
      const doc = content.get(id);
      if (options.ifMatch !== doc._etag) throw precondition();
      for (const [key, value] of Object.entries(updates)) {
        if (value === undefined) delete doc[key];
        else doc[key] = value;
      }
      doc._etag = `${doc._etag}+`;
      return doc;
    }),
    upsertDoc: vi.fn(async (container, row) => {
      expect(container).toBe('admin_audit_logs');
      audit.push(row);
      return row;
    }),
  };
  return store;
}

const piece = (id, over = {}) => ({
  id,
  title: `Title of ${id}`,
  slug: `slug-${id}`,
  type: 'blog',
  contentStatus: 'published',
  Live: true,
  Status: 'Draft',
  content: 'Body text that must never be in an answer.',
  publishedAt: '2026-01-05T00:00:00.000Z',
  updatedAt: '2026-01-06T00:00:00.000Z',
  _etag: `etag-${id}`,
  ...over,
});

const handlersOver = (store, guard = guardAs('publisher')) =>
  createContentWorkflowHandlers({ guard, store, now: () => NOW, uuid: () => `audit-${store.audit.length + 1}` });

const fixture = () =>
  memStore([
    piece('stale-1'),
    piece('stale-2', { Status: 'Archived', Title: 'Capital Title', title: undefined }),
    piece('clean', { Status: undefined }),
    piece('legacy-live', { Status: 'Live', Live: false, contentStatus: 'approved' }),
    piece('real-draft', { Live: false, contentStatus: 'drafting' }),
    piece('deleted', { softDeletedAt: '2026-02-01T00:00:00.000Z' }),
  ]);

describe('carriesStaleLabel', () => {
  it.each([
    ['a live piece that still says Draft', piece('a'), true],
    ['a live piece with no old field', piece('a', { Status: undefined }), false],
    ['a piece that is public by the old word itself', piece('a', { Status: 'Live', Live: false, contentStatus: 'approved' }), false],
    ['a draft, which is not public', piece('a', { Live: false, contentStatus: 'drafting' }), false],
    ['a deleted piece', piece('a', { softDeletedAt: '2026-02-01T00:00:00.000Z' }), false],
    ['a field that is not text', piece('a', { Status: null }), false],
  ])('%s', (_label, doc, expected) => {
    expect(carriesStaleLabel(doc)).toBe(expected);
  });
});

describe('cleanLegacyStatusLabels', () => {
  it('lists what it would change on a dry run and writes nothing', async () => {
    const store = fixture();
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest(), context);
    expect(res.status).toBe(200);
    expect(parse(res)).toEqual({
      success: true,
      dryRun: true,
      field: 'Status',
      cap: LEGACY_STATUS_CLEANUP_MAX,
      capReached: false,
      found: 2,
      alreadyClean: 2,
      items: [
        { id: 'stale-1', title: 'Title of stale-1', slug: 'slug-stale-1', container: 'content', type: 'blog', contentStatus: 'published', legacyStatus: 'Draft' },
        { id: 'stale-2', title: 'Capital Title', slug: 'slug-stale-2', container: 'content', type: 'blog', contentStatus: 'published', legacyStatus: 'Archived' },
      ],
    });
    expect(res.body).not.toContain('Body text');
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.content.get('stale-1').Status).toBe('Draft');
  });

  it('does not take anything but `apply: true` as the word to write', async () => {
    const store = fixture();
    for (const body of [{ apply: 'true' }, { apply: 1 }, { dryRun: false }, null]) {
      const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body }), context);
      expect(parse(res).dryRun).toBe(true);
    }
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('removes only the old field on apply, under the version it read, with one audit row per piece and no title in it', async () => {
    const store = fixture();
    const before = structuredClone(store.content.get('stale-1'));
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(parse(res)).toMatchObject({ dryRun: false, found: 2, changed: 2, skipped: 0, alreadyClean: 2 });
    expect(parse(res).items.map((item) => [item.id, item.outcome])).toEqual([
      ['stale-1', 'changed'],
      ['stale-2', 'changed'],
    ]);

    expect(store.patchDoc.mock.calls).toEqual([
      ['content', 'stale-1', { Status: undefined }, { ifMatch: 'etag-stale-1' }],
      ['content', 'stale-2', { Status: undefined }, { ifMatch: 'etag-stale-2' }],
    ]);
    // Everything but the old field and the record's version is as it was.
    const { Status: _removed, _etag: _was, ...kept } = before;
    const { _etag: _now, ...after } = store.content.get('stale-1');
    expect(after).toEqual(kept);
    expect('Status' in store.content.get('stale-1')).toBe(false);
    // The pieces it had no business with are untouched.
    expect(store.content.get('legacy-live').Status).toBe('Live');
    expect(store.content.get('real-draft').Status).toBe('Draft');
    expect(store.content.get('deleted').Status).toBe('Draft');

    expect(store.audit).toHaveLength(2);
    expect(store.audit[0]).toMatchObject({
      action: LEGACY_STATUS_AUDIT_ACTION,
      userId: 'u1',
      timestamp: NOW.toISOString(),
      contentId: 'stale-1',
      contentTitle: null,
      details: { contentId: 'stale-1', field: 'Status', removedValue: 'Draft' },
    });
    expect(JSON.stringify(store.audit)).not.toContain('Title of');
    expect(JSON.stringify(store.audit)).not.toContain('Capital Title');
  });

  it('keeps at most 100 characters of the removed label in the audit row', async () => {
    const long = 'x'.repeat(REMOVED_VALUE_MAX + 50);
    const store = memStore([piece('long-label', { Status: long })]);
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(parse(res)).toMatchObject({ changed: 1 });
    expect(store.audit[0].details.removedValue).toBe('x'.repeat(REMOVED_VALUE_MAX));
    expect('Status' in store.content.get('long-label')).toBe(false);
  });

  const auditDown = () => Object.assign(new Error('audit down secret-detail'), { code: 503 });

  it('puts the label back when the audit write fails, answers 500, and a rerun does both steps', async () => {
    const store = fixture();
    store.upsertDoc.mockRejectedValueOnce(auditDown());
    const h = handlersOver(store);
    const res = await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('secret-detail');
    // The first piece has its label again and no audit row; the second was not reached.
    expect(store.content.get('stale-1').Status).toBe('Draft');
    expect(store.content.get('stale-2').Status).toBe('Archived');
    expect(store.audit).toEqual([]);
    // The put-back was guarded by the version the removal left, not the one first read.
    expect(store.patchDoc).toHaveBeenLastCalledWith(
      'content',
      'stale-1',
      { Status: 'Draft' },
      { ifMatch: 'etag-stale-1+' }
    );
    const again = parse(await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(again).toMatchObject({ found: 2, changed: 2 });
    expect(store.content.get('stale-1')).not.toHaveProperty('Status');
    expect(store.audit.map((row) => row.contentId)).toEqual(['stale-1', 'stale-2']);
  });

  it('does not write over a piece someone saved between the removal and the failed audit write', async () => {
    const store = fixture();
    store.upsertDoc.mockImplementationOnce(async () => {
      // Someone saves the piece while the audit write is failing.
      store.content.get('stale-1')._etag = 'etag-saved-by-someone';
      store.content.get('stale-1').title = 'Edited meanwhile';
      throw auditDown();
    });
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(500);
    expect(parse(res).error).toBe('Failed to clean the old status labels');
    expect(store.content.get('stale-1')).not.toHaveProperty('Status');
    expect(store.content.get('stale-1').title).toBe('Edited meanwhile');
  });

  it('does not try to put the label back when the removal answered no version to guard it with', async () => {
    const store = fixture();
    store.upsertDoc.mockRejectedValueOnce(auditDown());
    const realPatch = store.patchDoc.getMockImplementation();
    store.patchDoc.mockImplementationOnce(async (...args) => {
      await realPatch(...args);
      return undefined;
    });
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(500);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    expect(store.content.get('stale-1')).not.toHaveProperty('Status');
  });

  it('still answers the fixed sentence when the label cannot be put back either', async () => {
    const store = fixture();
    store.upsertDoc.mockRejectedValueOnce(auditDown());
    const realPatch = store.patchDoc.getMockImplementation();
    store.patchDoc
      .mockImplementationOnce(realPatch)
      .mockRejectedValueOnce(Object.assign(new Error('store down other-detail'), { code: 500 }));
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(500);
    expect(parse(res).error).toBe('Failed to clean the old status labels');
    expect(res.body).not.toMatch(/secret-detail|other-detail/);
  });

  it('takes `?apply=true` on the address as the same word', async () => {
    const store = fixture();
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ query: { apply: 'true' } }), context);
    expect(parse(res)).toMatchObject({ dryRun: false, changed: 2 });
  });

  it('skips a piece that changed since it was read, without a second try, and carries on', async () => {
    const store = fixture();
    // Someone saves stale-1 between the read and the write: its version moves on.
    const realQuery = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (...args) => {
      const rows = await realQuery(...args);
      if (args[1] === LEGACY_STATUS_QUERY) store.content.get('stale-1')._etag = 'etag-newer';
      return rows;
    });
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(parse(res)).toMatchObject({ found: 2, changed: 1, skipped: 1 });
    expect(parse(res).items.map((item) => [item.id, item.outcome])).toEqual([
      ['stale-1', 'skipped'],
      ['stale-2', 'changed'],
    ]);
    expect(store.patchDoc.mock.calls.filter(([, id]) => id === 'stale-1')).toHaveLength(1);
    expect(store.content.get('stale-1').Status).toBe('Draft');
    expect(store.audit.map((row) => row.contentId)).toEqual(['stale-2']);
  });

  it('skips a piece that carries no version to guard the write with', async () => {
    const store = memStore([piece('no-version', { _etag: undefined })]);
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(parse(res)).toMatchObject({ changed: 0, skipped: 1 });
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('finds nothing to do on a second apply', async () => {
    const store = fixture();
    const h = handlersOver(store);
    await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    store.patchDoc.mockClear();
    store.upsertDoc.mockClear();
    const again = parse(await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(again).toMatchObject({ found: 0, changed: 0, skipped: 0, alreadyClean: 4, items: [] });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it('stops at the cap, says so, and leaves the rest for the next call', async () => {
    const many = Array.from({ length: LEGACY_STATUS_CLEANUP_MAX + 5 }, (_, i) => piece(`p${String(i).padStart(3, '0')}`));
    const store = memStore(many);
    const h = handlersOver(store);
    const first = parse(await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(first).toMatchObject({
      cap: LEGACY_STATUS_CLEANUP_MAX,
      capReached: true,
      found: LEGACY_STATUS_CLEANUP_MAX,
      changed: LEGACY_STATUS_CLEANUP_MAX,
      alreadyClean: null,
    });
    const second = parse(await h.cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(second).toMatchObject({ capReached: false, found: 5, changed: 5, alreadyClean: LEGACY_STATUS_CLEANUP_MAX });
  });

  it('holds every row the query returns to the public rule before it writes', async () => {
    const store = fixture();
    // A query that answered too much must still not get a draft or a clean piece changed.
    store.queryDocs.mockImplementation(async () => [...store.content.values()].map((doc) => ({ ...doc })));
    const res = parse(await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(res.items.map((item) => item.id)).toEqual(['stale-1', 'stale-2']);
    expect(store.content.get('real-draft').Status).toBe('Draft');
    // The count is held to the same rule: the draft and the deleted piece are not "already clean".
    expect(res.alreadyClean).toBe(2);
  });

  /** A row the wide SQL lets through and the public rule refuses: a list for a status, holding a draft stage. */
  const listStatusDraft = (id) => piece(id, { contentStatus: ['drafting'] });
  /** A store whose query answers every row, as the wide SQL would for these. */
  const wideStore = (docs) => {
    const store = memStore(docs);
    store.queryDocs.mockImplementation(async (_container, query) => {
      const window = query === PUBLISHED_ROWS_QUERY ? PUBLISHED_READ_WINDOW : LEGACY_STATUS_READ_WINDOW;
      return [...store.content.values()].slice(0, window + 1).map((doc) => ({ ...doc }));
    });
    return store;
  };

  it('does not count or list a piece the query let through and the public rule refuses', async () => {
    const store = wideStore([listStatusDraft('not-public'), piece('stale'), piece('clean', { Status: undefined })]);
    const res = parse(await handlersOver(store).cleanLegacyStatusLabels(makeRequest(), context));
    expect(res.items.map((item) => item.id)).toEqual(['stale']);
    expect(res).toMatchObject({ found: 1, alreadyClean: 1, capReached: false });
  });

  it('finds the real pieces behind more refused rows than the cap holds', async () => {
    const refused = Array.from({ length: LEGACY_STATUS_CLEANUP_MAX + 20 }, (_, i) => listStatusDraft(`refused-${i}`));
    const store = wideStore([...refused, piece('stale-behind')]);
    const res = parse(await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context));
    expect(res).toMatchObject({ found: 1, changed: 1, capReached: false, alreadyClean: 0 });
    expect(store.content.get('stale-behind')).not.toHaveProperty('Status');
    expect(store.content.get('refused-0').Status).toBe('Draft');
  });

  it('says more may be left, and gives no count, when the read itself was cut short', async () => {
    const refused = Array.from({ length: LEGACY_STATUS_READ_WINDOW + 1 }, (_, i) => listStatusDraft(`refused-${i}`));
    const store = wideStore(refused);
    const res = parse(await handlersOver(store).cleanLegacyStatusLabels(makeRequest(), context));
    expect(res).toMatchObject({ found: 0, capReached: true, alreadyClean: null, items: [] });
  });

  it('gives no count when there are more public pieces than the count reads', async () => {
    const store = fixture();
    const realQuery = store.queryDocs.getMockImplementation();
    store.queryDocs.mockImplementation(async (container, query) =>
      query === PUBLISHED_ROWS_QUERY
        ? Array.from({ length: PUBLISHED_READ_WINDOW + 1 }, () => ({ Live: true }))
        : realQuery(container, query)
    );
    const res = parse(await handlersOver(store).cleanLegacyStatusLabels(makeRequest(), context));
    expect(res).toMatchObject({ found: 2, capReached: false, alreadyClean: null });
  });

  it('answers a fixed sentence, and nothing of the error, when a write fails for another reason', async () => {
    const store = fixture();
    store.patchDoc.mockRejectedValueOnce(Object.assign(new Error('secret-detail stale-1'), { code: 500 }));
    const res = await handlersOver(store).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(500);
    expect(parse(res).error).toBe('Failed to clean the old status labels');
    expect(res.body).not.toContain('secret-detail');
  });

  it('asks for the publisher role, and refuses an editor before any read', async () => {
    expect(LEGACY_STATUS_CLEANUP_ROLE).toBe('publisher');
    const store = fixture();
    const guard = guardAs('editor');
    const res = await handlersOver(store, guard).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'publisher');
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('refuses an agent key in the handler, whatever role its guard answered', async () => {
    const store = fixture();
    const guard = guardAs('publisher', { agent: 'example-agent' });
    const res = await handlersOver(store, guard).cleanLegacyStatusLabels(makeRequest({ body: { apply: true } }), context);
    expect(res.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('has no row in the agent key table, so the admin guard refuses a key first', () => {
    expect(POLICY.some((row) => row.route === 'cleanLegacyStatusLabels')).toBe(false);
  });

  it('reads no body text and asks for one more row than its window', () => {
    expect(LEGACY_STATUS_READ_WINDOW).toBeGreaterThan(LEGACY_STATUS_CLEANUP_MAX);
    expect(LEGACY_STATUS_QUERY).toContain(`SELECT TOP ${LEGACY_STATUS_READ_WINDOW + 1} `);
    expect(PUBLISHED_ROWS_QUERY).toContain(`SELECT TOP ${PUBLISHED_READ_WINDOW + 1} `);
    expect(PUBLISHED_ROWS_QUERY).not.toMatch(/SELECT \*|COUNT\(|c\["content"\]|c\["title"\]/);
    expect(LEGACY_STATUS_QUERY).not.toMatch(/SELECT \*|c\["content"\]|c\["Content"\]|blogDraft/);
    expect(LEGACY_STATUS_QUERY).toContain('IS_STRING(c["Status"]) AND c["Status"] != "Live"');
  });
});
