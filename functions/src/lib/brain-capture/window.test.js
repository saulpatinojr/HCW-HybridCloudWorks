/**
 * The captures window's routes (#2476, step 4) over an in-memory store.
 * Everything said here is invented for the test.
 */
import { describe, expect, it, vi } from 'vitest';
import { evaluatePredicate } from '../../../test/cosmos-predicate.js';
import { memoryStore } from '../../../test/memory-store.js';
import { AUDIT_CONTAINER } from '../audit.js';
import { createRoleGuard } from '../auth/require-role.js';
import { RECORDS } from '../brain/model.js';
import { JOBS_CONTAINER } from '../jobs.js';
import { buildCandidateDocument, contentHash, receiptIdFor } from './candidate.js';
import { ROUTE_JOB_TYPE } from './route-job.js';
import { createNewsCounter } from './news-signals.js';
import { ROUTER_SETTINGS_ID } from './router.js';
import { MAX_NOTE_TAGS } from './classify.js';
import { TOPIC_TAGS } from './tag-registry.js';
import { LIST_LENGTH, SHOWN_CHARACTERS, WINDOW_DAYS } from './window-read.js';
import { ROUTE_AGAIN_HOLD_MS, createCaptureWindowHandlers } from './window.js';

// Placeholder ids only: this repository is public.
const OWNER = '00000000-0000-0000-0000-000000000001';
const TENANT = '00000000-0000-0000-0000-000000000002';
const ENV = { BRAIN_ENABLED: 'true', BRAIN_OWNER_OID: OWNER, BRAIN_OWNER_TENANT_ID: TENANT };
const NOW = new Date('2026-12-30T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY);
const PERSON = { oid: OWNER, tid: TENANT, name: 'Example Owner', scp: 'access_as_admin', roles: ['Admin'] };

const field = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);

/** What Cosmos would answer to the window's shapes of query, read from the query's own words. */
function answers({ query, parameters, docs }) {
  const list = /^SELECT TOP (\d+) (?:\*|[\w., ]+) FROM c WHERE (.+) ORDER BY c\.([\w.]+) DESC$/.exec(query);
  if (list) {
    const [, top, where, order] = list;
    return docs
      .filter((doc) => field(doc, order) !== undefined && evaluatePredicate(where, doc, parameters))
      .sort((a, b) => String(field(b, order)).localeCompare(String(field(a, order))))
      .slice(0, Number(top));
  }
  const reason = /^SELECT VALUE COUNT\(1\) FROM c WHERE (.+) AND c\.decision\.reason = "([\w-]+)"$/.exec(query);
  if (reason)
    return [docs.filter((doc) => evaluatePredicate(reason[1], doc, parameters) && field(doc, 'decision.reason') === reason[2]).length];
  const counts = /^SELECT c\.status, COUNT\(1\) AS n FROM c WHERE (.+) GROUP BY c\.status$/.exec(query);
  if (!counts) throw new Error(`unreadable query ${query}`);
  const found = docs.filter((doc) => evaluatePredicate(counts[1], doc, parameters)).map((doc) => doc.status);
  return [...new Set(found)].map((status) => ({ status, n: found.filter((one) => one === status).length }));
}

function setup({ user = PERSON, now = () => NOW } = {}) {
  const store = memoryStore({}, { query: answers });
  const repo = { store, ownerId: OWNER, read: vi.fn(async () => null), commit: vi.fn() };
  const guard = createRoleGuard({
    verifier: { verify: async () => user },
    delegatedScope: 'access_as_admin',
    lookupAdmin: async () => ({ active: true, role: 'editor' }),
  });
  const send = vi.fn();
  const log = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
  const routes = createCaptureWindowHandlers({ guard, repo, send, env: ENV, log, now });
  const call = async (action, { receiptId, body = {} } = {}) => {
    const answer = await routes[action](
      {
        params: { receiptId },
        query: new URLSearchParams(),
        headers: { get: (name) => (name.toLowerCase() === 'authorization' ? 'Bearer fake' : null) },
        json: async () => body,
      },
      log,
    );
    return { status: answer.status, headers: answer.headers, body: JSON.parse(answer.body) };
  };
  return { store, repo, routes, send, log, call };
}

let next = 0;
/** Store one capture as it stands after the router looked at it, and answer its receipt id. */
async function capture(store, { status = 'received', receivedAt = NOW, text = 'Example words for a test.', ...more } = {}) {
  next += 1;
  const { decision, ...fields } = more;
  const sourceId = `msg-${next}`;
  const receiptId = receiptIdFor('koda', sourceId, contentHash(text));
  const doc = buildCandidateDocument(
    { text, sourceId, kind: 'idea', authorship: 'owner-words', url: null, capturedAt: receivedAt.toISOString() },
    { agentId: 'koda', receiptId, hash: contentHash(text), now: receivedAt },
  );
  await store.createDoc(RECORDS, {
    ...doc,
    ...fields,
    ownerId: OWNER,
    status,
    ...(status !== 'received' && { decision: { decidedAt: receivedAt.toISOString(), reason: 'not-useful', tags: [], why: {}, ...decision } }),
  });
  return receiptId;
}
const stored = (store, receiptId) => store.readDoc(RECORDS, `candidate_${receiptId}`, OWNER);
const jobsIn = (store) => store.createDoc.mock.calls.filter(([container]) => container === JOBS_CONTAINER).map(([, doc]) => doc);

describe('the captures window: what it shows', () => {
  it('says nothing has come in, and that the router runs, when there is nothing', async () => {
    const { call } = setup();
    const { status, headers, body } = await call('overview');
    expect(status).toBe(200);
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(body.router).toEqual({ paused: false, readPages: false, changedAt: null });
    expect(body.windowDays).toBe(WINDOW_DAYS);
    expect(body.recent).toEqual({ counts: { received: 0, admitted: 0, proposed: 0, dropped: 0 }, decided: 0, madeByOwner: 0, admissionRate: null });
    expect(body.lists.admitted).toEqual({ items: [], more: false });
  });

  it('shows each capture under its status with whose words, the key, the reason, the tags and the note', async () => {
    const { store, call } = setup();
    const admitted = await capture(store, {
      status: 'admitted',
      decision: { reason: 'fits-existing-tag', tags: ['topic/devops'], why: { 'topic/devops': ['terraform', 'github actions'] }, noteId: 'capture-1' },
    });
    const area = await capture(store, { status: 'proposed', authorship: 'ai-written', decision: { reason: 'new-area', proposedTerms: ['gardening'] } });
    await capture(store, { status: 'dropped' });
    const { lists } = (await call('overview')).body;
    expect(lists.admitted.items).toEqual([
      {
        receiptId: admitted,
        status: 'admitted',
        reason: 'fits-existing-tag',
        receivedAt: NOW.toISOString(),
        decidedAt: NOW.toISOString(),
        kind: 'idea',
        authorship: 'owner-words',
        sentBy: 'Koda',
        text: 'Example words for a test.',
        cut: false,
        url: null,
        tags: ['topic/devops'],
        proposedTerms: [],
        why: { 'topic/devops': ['terraform', 'github actions'] },
        noteId: 'capture-1',
        relatedNoteId: null,
      },
    ]);
    expect(lists.proposed.items[0]).toMatchObject({ receiptId: area, authorship: 'ai-written', proposedTerms: ['gardening'], noteId: null });
    expect(lists.dropped.items).toHaveLength(1);
    expect(lists.received.items).toHaveLength(0);
  });

  it('lists the newest few of a status, newest first, and says when there are more', async () => {
    const { store, call } = setup();
    for (let day = LIST_LENGTH; day >= 0; day -= 1) await capture(store, { status: 'dropped', receivedAt: daysAgo(day) });
    const { items, more } = (await call('overview')).body.lists.dropped;
    expect(items).toHaveLength(LIST_LENGTH);
    expect(more).toBe(true);
    expect(items.map((item) => item.decidedAt)).toEqual(Array.from({ length: LIST_LENGTH }, (_, day) => daysAgo(day).toISOString()));
  });

  it('gives the admission rate of the decided captures, for this window and the one before', async () => {
    const { store, call } = setup();
    await capture(store, { status: 'admitted', receivedAt: daysAgo(1) });
    await capture(store, { status: 'proposed', receivedAt: daysAgo(2) });
    await capture(store, { status: 'dropped', receivedAt: daysAgo(3) });
    await capture(store, { receivedAt: daysAgo(4) });
    await capture(store, { status: 'admitted', receivedAt: daysAgo(WINDOW_DAYS + 1) });
    await capture(store, { status: 'admitted', receivedAt: daysAgo(WINDOW_DAYS * 2 + 1) });
    const { recent, before } = (await call('overview')).body;
    expect(recent).toEqual({ counts: { received: 1, admitted: 1, proposed: 1, dropped: 1 }, decided: 3, madeByOwner: 0, admissionRate: 33 });
    expect(before).toMatchObject({ decided: 1, admissionRate: 100 });
  });

  it('leaves a capture the owner made a note out of the router’s admission rate', async () => {
    const { store, call } = setup();
    await capture(store, { status: 'admitted', receivedAt: daysAgo(1), decision: { reason: 'fits-existing-tag' } });
    for (const day of [2, 3, WINDOW_DAYS + 1])
      await capture(store, { status: 'admitted', receivedAt: daysAgo(day), decision: { reason: 'made-by-owner' } });
    await capture(store, { status: 'dropped', receivedAt: daysAgo(4) });
    const { recent, before } = (await call('overview')).body;
    expect(recent).toEqual({ counts: { received: 0, admitted: 3, proposed: 0, dropped: 1 }, decided: 4, madeByOwner: 2, admissionRate: 25 });
    expect(before).toMatchObject({ decided: 1, madeByOwner: 1, admissionRate: 0 });
  });

  it('asks only the brain’s own container and the owner’s partition', async () => {
    const { store, call } = setup();
    await call('overview');
    expect(store.queryDocs.mock.calls.length).toBeGreaterThan(0);
    for (const [container, sql, parameters, options] of store.queryDocs.mock.calls) {
      expect(container).toBe(RECORDS);
      expect(sql).toMatch(/c\.ownerId = @owner AND c\.type = "(?:candidate|news-signal)"/);
      expect(parameters[0]).toEqual({ name: '@owner', value: OWNER });
      expect(options).toEqual({ partitionKey: OWNER });
    }
  });

  it('cuts a long text without cutting a character in half', async () => {
    const { store, call } = setup();
    await capture(store, { text: `a${'😀'.repeat(SHOWN_CHARACTERS)}` });
    const [item] = (await call('overview')).body.lists.received.items;
    expect(item.cut).toBe(true);
    expect(item.text).toBe(`a${'😀'.repeat(SHOWN_CHARACTERS - 1)}`);
  });
});

describe('what the news is about', () => {
  const news = (site, title, day = NOW) => ({ url: `https://${site}/${encodeURIComponent(title)}`, title, publishedAt: day.toISOString() });
  const newArea = { reason: 'new-area', proposedTerms: ['gardening'] };
  const link = (store, site, day) =>
    capture(store, {
      status: 'proposed',
      kind: 'saved-url',
      url: `https://${site}/${day}`,
      receivedAt: daysAgo(day),
      capturedAt: daysAgo(day).toISOString(),
      decision: newArea,
    });

  it('counts stories, sites and saved links for each tag in the last 14 days, busiest first', async () => {
    const { store, call } = setup();
    const count = createNewsCounter({ createDoc: store.createDoc, ownerId: OWNER, now: () => NOW });
    await count([
      news('one.example', 'Terraform example released'),
      news('two.example', 'Terraform Example: released!'),
      news('one.example', 'Another Terraform story', daysAgo(13)),
      news('one.example', 'An old Terraform story', daysAgo(14)),
      news('one.example', 'Kubernetes example'),
      news('one.example', 'A story with no tag'),
    ]);
    await capture(store, {
      status: 'proposed',
      kind: 'saved-url',
      url: 'https://three.example/k8s',
      decision: { reason: 'middle-confidence', why: { 'topic/kubernetes': ['kubernetes'] } },
    });
    const { signals } = (await call('overview')).body;
    expect(signals.newsDays).toBe(14);
    expect(signals.tags).toEqual([
      { tag: 'topic/devops', stories: 2, sites: 2, savedLinks: 0 },
      { tag: 'topic/kubernetes', stories: 1, sites: 1, savedLinks: 1 },
    ]);
    expect(signals).toMatchObject({ cut: false, areas: [], moreAreas: false });
    // Counts only: no word of a verdict on the news, whose numbers the owner has not chosen.
    expect(Object.keys(signals.rules)).toEqual(['savedLinks', 'ownIdeas']);
  });

  it('names a new area that would have met a rule, and makes nothing of it', async () => {
    const { store, repo, send, call } = setup();
    for (const [site, day] of [['a.example', 30], ['a.example', 25], ['b.example', 12]]) await link(store, site, day);
    expect((await call('overview')).body.signals.areas).toEqual([]);
    await link(store, 'a.example', 9);
    // An AI's words are not the owner's idea, however many days they come on.
    for (const day of [1, 2, 3])
      await capture(store, {
        status: 'proposed',
        authorship: 'ai-written',
        capturedAt: daysAgo(day).toISOString(),
        decision: { ...newArea, proposedTerms: ['beekeeping'] },
      });
    const writes = store.createDoc.mock.calls.length;
    expect((await call('overview')).body.signals.areas).toEqual([
      { topic: 'gardening', rule: 'saved-links', metAt: daysAgo(9).toISOString() },
    ]);
    expect(store.createDoc.mock.calls).toHaveLength(writes);
    expect(repo.commit).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(store.audit).toEqual([]);
  });
});

describe('pause and resume', () => {
  it('writes the record the router reads, once, with an audit row of the switch alone', async () => {
    const { store, call } = setup();
    expect((await call('setRouter', { body: { paused: true } })).body).toEqual({ router: { paused: true, readPages: false, changedAt: NOW.toISOString() } });
    expect(await store.readDoc(RECORDS, ROUTER_SETTINGS_ID, OWNER)).toMatchObject({ paused: true, ownerId: OWNER, type: 'capture-router' });
    expect((await call('overview')).body.router.paused).toBe(true);
    await call('setRouter', { body: { paused: true } });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    await call('setRouter', { body: { paused: false } });
    expect((await call('overview')).body.router.paused).toBe(false);
    expect(store.audit.map((row) => row.action)).toEqual(['brain_capture_router_paused', 'brain_capture_router_resumed']);
    expect(store.audit[0]).toMatchObject({ userId: OWNER, resource: 'capture-router', before: { paused: false }, after: { paused: true } });
  });

  it('writes nothing when resumed before it was ever paused', async () => {
    const { store, call } = setup();
    expect((await call('setRouter', { body: { paused: false } })).status).toBe(200);
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.audit).toEqual([]);
  });

  it('reads again when another save got there first, and says so when it keeps happening', async () => {
    const { store, call } = setup();
    await call('setRouter', { body: { paused: true } });
    const changed = Object.assign(new Error('changed'), { code: 412 });
    store.fail(RECORDS, ROUTER_SETTINGS_ID, 'replaceDocIfMatch', changed);
    expect((await call('setRouter', { body: { paused: false } })).body.router.paused).toBe(false);
    store.fail(RECORDS, ROUTER_SETTINGS_ID, 'replaceDocIfMatch', changed, 3);
    expect(await call('setRouter', { body: { paused: true } })).toMatchObject({ status: 409, body: { code: 'BUSY' } });
  });

  it('lets the router read saved pages, off until switched on, and leaves the pause and its time alone', async () => {
    let at = NOW;
    const { store, call } = setup({ now: () => at });
    await call('setRouter', { body: { paused: true } });
    at = new Date(NOW.getTime() + DAY);
    const on = { paused: true, readPages: true, changedAt: NOW.toISOString() };
    expect((await call('setRouter', { body: { readPages: true } })).body).toEqual({ router: on });
    expect((await call('overview')).body.router).toEqual(on);
    await call('setRouter', { body: { readPages: false } });
    expect((await call('overview')).body.router).toEqual({ ...on, readPages: false });
    expect(store.audit.slice(1).map(({ action, before, after }) => [action, before, after])).toEqual([
      ['brain_capture_pages_on', { readPages: false }, { readPages: true }],
      ['brain_capture_pages_off', { readPages: true }, { readPages: false }],
    ]);
  });

  it.each([{ paused: 'yes' }, { readPages: 1 }, {}, { paused: true, readPages: true }, { other: true }])('refuses %j', async (body) => {
    const { store, call } = setup();
    expect((await call('setRouter', { body })).status).toBe(400);
    expect(store.createDoc).not.toHaveBeenCalled();
  });
});

describe('rescue', () => {
  it('holds a dropped capture as proposed, never admitted, writes no note, and is safe to press twice', async () => {
    const { store, repo, send, call } = setup();
    const receiptId = await capture(store, { status: 'dropped', text: 'Secret words.' });
    for (let press = 0; press < 2; press += 1)
      expect((await call('rescue', { receiptId })).body.capture).toMatchObject({ receiptId, status: 'proposed', reason: 'rescued', noteId: null });
    const doc = await stored(store, receiptId);
    expect(doc.status).toBe('proposed');
    expect(doc.history).toHaveLength(1);
    expect(doc.history[0]).toMatchObject({ by: 'owner', reason: 'rescued' });
    expect(repo.commit).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(store.audit).toHaveLength(1);
    expect(store.audit[0]).toMatchObject({ action: 'brain_capture_rescued', resource: `capture:${receiptId}` });
    expect(JSON.stringify(store.audit)).not.toContain('Secret words');
  });

  it.each(['received', 'admitted', 'proposed'])('refuses a capture that is %s', async (status) => {
    const { store, call } = setup();
    const receiptId = await capture(store, { status });
    expect(await call('rescue', { receiptId })).toMatchObject({ status: 409, body: { code: 'NOT_DROPPED' } });
    expect((await stored(store, receiptId)).status).toBe(status);
    expect(store.audit).toEqual([]);
  });
});

describe('make this a note', () => {
  it('sends the tags the owner may pick, so the page can draw the button', async () => {
    const { call } = setup();
    expect((await call('overview')).body).toMatchObject({ noteTags: [...TOPIC_TAGS], mostNoteTags: MAX_NOTE_TAGS });
  });

  it('makes a held capture a note once, with one audit row that names only the receipt', async () => {
    const { store, repo, send, call } = setup();
    const receiptId = await capture(store, { status: 'proposed', text: 'Secret words.', decision: { reason: 'rescued' } });
    repo.commit.mockImplementation(async (record) => ({ ...record, version: 1 }));
    const answers = [];
    for (let press = 0; press < 2; press += 1) answers.push(await call('makeNote', { receiptId, body: { tags: ['topic/ai'] } }));
    const [first, second] = answers;
    expect(first.body).toMatchObject({ joined: false, capture: { receiptId, status: 'admitted', reason: 'made-by-owner', tags: ['topic/ai'] } });
    expect(first.body.capture.noteId).toBe(repo.commit.mock.calls[0][0].id);
    expect(second.body.capture).toEqual(first.body.capture);
    expect(repo.commit).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(store.audit).toHaveLength(1);
    expect(store.audit[0]).toMatchObject({
      action: 'brain_capture_made_note',
      resource: `capture:${receiptId}`,
      before: { status: 'proposed' },
      after: { status: 'admitted' },
    });
    expect(JSON.stringify(store.audit)).not.toMatch(/Secret words|topic\/ai/);
  });

  it.each([
    ['no list', {}],
    ['a tag the vault does not have', { tags: ['topic/gardening'] }],
    ['a tag that is not a topic tag', { tags: ['capture'] }],
    ['too many', { tags: TOPIC_TAGS.slice(0, MAX_NOTE_TAGS + 1) }],
  ])('refuses %s, and writes nothing', async (_, body) => {
    const { store, repo, call } = setup();
    const receiptId = await capture(store, { status: 'proposed' });
    expect(await call('makeNote', { receiptId, body })).toMatchObject({ status: 400, body: { code: 'INVALID' } });
    expect((await stored(store, receiptId)).status).toBe('proposed');
    expect(repo.commit).not.toHaveBeenCalled();
    expect(store.audit).toEqual([]);
  });

  it.each(['received', 'dropped'])('refuses a capture that is %s', async (status) => {
    const { store, repo, call } = setup();
    const receiptId = await capture(store, { status });
    expect(await call('makeNote', { receiptId, body: { tags: [] } })).toMatchObject({ status: 409, body: { code: 'NOT_HELD' } });
    expect(repo.commit).not.toHaveBeenCalled();
    expect(store.audit).toEqual([]);
  });

  it('keeps counting the area of a capture that became a note with no tag', async () => {
    const { store, repo, call } = setup();
    repo.commit.mockImplementation(async (record) => ({ ...record, version: 1 }));
    const ids = [];
    for (const day of [1, 2, 3])
      ids.push(
        await capture(store, {
          status: 'proposed',
          text: `Gardening idea ${day}`,
          capturedAt: daysAgo(day).toISOString(),
          decision: { reason: 'new-area', proposedTerms: ['gardening'] },
        }),
      );
    const before = (await call('overview')).body.signals.areas;
    expect(before).toMatchObject([{ topic: 'gardening', rule: 'own-ideas' }]);
    await call('makeNote', { receiptId: ids[0], body: { tags: [] } });
    expect((await call('overview')).body.signals.areas).toEqual(before);
  });
});

describe('route again', () => {
  it('makes one routing job and sends its message, however often it is pressed', async () => {
    let at = NOW.getTime();
    const { store, send, call } = setup({ now: () => new Date(at) });
    const receiptId = await capture(store, { text: 'Secret words.' });
    expect((await call('routeAgain', { receiptId })).body).toEqual({ queued: true });
    expect((await call('routeAgain', { receiptId })).body).toEqual({ queued: false });
    const [job] = jobsIn(store);
    expect(job).toMatchObject({ type: ROUTE_JOB_TYPE, status: 'queued', payload: { candidateId: `candidate_${receiptId}`, attempt: 0 } });
    expect(send.mock.calls).toEqual([[{ jobId: job.id, type: ROUTE_JOB_TYPE }]]);
    expect(store.audit.map((row) => row.action)).toEqual(['brain_capture_routed_again']);
    expect(JSON.stringify(store.audit)).not.toContain('Secret words');
    // The capture itself is untouched: only the router decides.
    expect((await stored(store, receiptId)).status).toBe('received');
    // Later, when that job came to nothing, a press makes a new one.
    at += ROUTE_AGAIN_HOLD_MS;
    expect((await call('routeAgain', { receiptId })).body).toEqual({ queued: true });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each(['admitted', 'proposed', 'dropped'])('refuses one that is already %s', async (status) => {
    const { store, send, call } = setup();
    const receiptId = await capture(store, { status });
    expect(await call('routeAgain', { receiptId })).toMatchObject({ status: 409, body: { code: 'DECIDED' } });
    expect(jobsIn(store)).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses while the router is paused, because the job would do nothing', async () => {
    const { store, call } = setup();
    const receiptId = await capture(store);
    await call('setRouter', { body: { paused: true } });
    expect(await call('routeAgain', { receiptId })).toMatchObject({ status: 409, body: { code: 'PAUSED' } });
    expect(jobsIn(store)).toEqual([]);
  });

  it('answers the fixed sentence when the job cannot be written, and logs none of the capture', async () => {
    const { store, log, call } = setup();
    const receiptId = await capture(store, { text: 'Secret words.' });
    store.createDoc.mockImplementationOnce(async () => {
      throw new Error(`could not write ${receiptId}`);
    });
    const { status, body } = await call('routeAgain', { receiptId });
    expect(status).toBe(500);
    expect(JSON.stringify([body, log.error.mock.calls, log.warn.mock.calls])).not.toMatch(new RegExp(`Secret|${receiptId}`));
    expect(store.audit).toEqual([]);
  });
});

describe('who may use it, and what it can reach', () => {
  const ALL = ['overview', 'setRouter', 'rescue', 'makeNote', 'routeAgain'];

  it('answers nobody but the Second Brain’s owner', async () => {
    const { store, routes, call } = setup({ user: { ...PERSON, oid: '00000000-0000-0000-0000-000000000009' } });
    const receiptId = await capture(store, { status: 'dropped' });
    expect(Object.keys(routes).sort()).toEqual([...ALL].sort());
    for (const action of ALL) expect((await call(action, { receiptId, body: { paused: true } })).status).toBe(404);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect((await stored(store, receiptId)).status).toBe('dropped');
  });

  it.each(['rescue', 'makeNote', 'routeAgain'])('%s names only a capture: any other id is not found', async (action) => {
    const { store, call } = setup();
    await store.createDoc(RECORDS, { id: 'note-1', type: 'note', ownerId: OWNER, status: 'dropped' });
    for (const receiptId of ['note-1', 'candidate_note-1', undefined, `cap_${'0'.repeat(40)}`])
      expect((await call(action, { receiptId })).status).toBe(404);
  });

  it('writes to the brain’s store, the jobs and the audit rows, and nowhere public', async () => {
    const { store, call } = setup();
    const dropped = await capture(store, { status: 'dropped' });
    const waiting = await capture(store);
    await call('rescue', { receiptId: dropped });
    await call('routeAgain', { receiptId: waiting });
    await call('setRouter', { body: { paused: true } });
    const written = [store.createDoc, store.replaceDocIfMatch, store.upsertDoc].flatMap((fn) => fn.mock.calls.map(([container]) => container));
    expect([...new Set(written)].sort()).toEqual([AUDIT_CONTAINER, RECORDS, JOBS_CONTAINER].sort());
  });
});
