import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { RECORDS, validateRecord } from '../brain/model.js';
import {
  CANDIDATES_PER_HOUR,
  MAX_CANDIDATE_TEXT_BYTES,
  contentHash,
  receiptIdFor,
  validateCandidate,
} from './candidate.js';
import { createCandidateStore } from './candidate-store.js';
import { HAND_OVER_AGAIN_AFTER_MS, captureQuotaKey, createCaptureHandlers } from './handlers.js';

// Placeholder ids only: this repository is public.
const OWNER = '00000000-0000-0000-0000-000000000001';
const TENANT = '00000000-0000-0000-0000-000000000002';
const ENV = { BRAIN_ENABLED: 'true', BRAIN_OWNER_OID: OWNER, BRAIN_OWNER_TENANT_ID: TENANT };
const NOW = new Date('2026-12-29T10:00:00.000Z');
const authFor = (agent) => ({ user: { agent }, record: {} });
const KODA = authFor('koda');
const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

/** The memory store, with the counter's compare-and-increment answering 404 so the quota takes its read-then-write path. */
function setup({ env = ENV, initial = {}, now = () => NOW, queueRouting = null } = {}) {
  const store = memoryStore(initial);
  store.incrementIf = vi.fn(async () => {
    throw Object.assign(new Error('not found'), { code: 404 });
  });
  const handlers = createCaptureHandlers({ store, env, now, queueRouting });
  return { store, handlers };
}

const post = (body) => ({ headers: { get: () => null }, json: async () => body });
const get = (receiptId) => ({ headers: { get: () => null }, params: { receiptId } });
const parse = (response) => ({ ...response, body: JSON.parse(response.body) });
const IDEA = { text: 'Example idea about landing zones for a made-up company.', sourceId: 'msg-0001', authorship: 'owner-words' };

describe('POST brain/candidates', () => {
  it('stores a candidate in the owner partition and answers a receipt that says nothing of the brain', async () => {
    const queueRouting = vi.fn();
    const { store, handlers } = setup({ queueRouting });
    const res = parse(await handlers.submit(post(IDEA), context, KODA));
    expect(res.status).toBe(202);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(res.body).toEqual({
      ok: true,
      stored: true,
      duplicate: false,
      receiptId: receiptIdFor('koda', 'msg-0001', contentHash(IDEA.text)),
      status: 'received',
      reason: null,
      receivedAt: NOW.toISOString(),
      decidedAt: null,
    });
    const doc = await store.readDoc(RECORDS, `candidate_${res.body.receiptId}`, OWNER);
    expect(doc).toMatchObject({
      type: 'candidate',
      ownerId: OWNER,
      agent: 'koda',
      inlet: 'agent:koda',
      kind: 'idea',
      authorship: 'owner-words',
      sourceId: 'msg-0001',
      text: IDEA.text,
      status: 'received',
      decision: null,
    });
    expect(queueRouting).toHaveBeenCalledTimes(1);
  });

  it('stores a retry once: the same key, source and words answer the same receipt and write nothing new', async () => {
    const queueRouting = vi.fn();
    const { store, handlers } = setup({ queueRouting });
    const first = parse(await handlers.submit(post(IDEA), context, KODA));
    const again = parse(
      await handlers.submit(post({ ...IDEA, text: `  ${IDEA.text.toUpperCase()}  ` }), context, KODA),
    );
    expect(again.status).toBe(200);
    // A retry is not counted against the hour's limit.
    expect(store.createDoc.mock.calls.filter(([container]) => container === 'submission_quota')).toHaveLength(1);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.receiptId).toBe(first.body.receiptId);
    expect(store.createDoc.mock.calls.filter(([container]) => container === RECORDS)).toHaveLength(1);
    expect(queueRouting).toHaveBeenCalledTimes(1);
  });

  it('hands a capture to the router once more when it is sent again and nothing decided it, counted against the hour', async () => {
    const queueRouting = vi.fn();
    let clock = NOW.getTime();
    const { store, handlers } = setup({ queueRouting, now: () => new Date(clock) });
    const sent = parse(await handlers.submit(post(IDEA), context, KODA));
    clock += HAND_OVER_AGAIN_AFTER_MS;
    const again = parse(await handlers.submit(post(IDEA), context, KODA));
    expect(again).toMatchObject({ status: 200, body: { duplicate: true, status: 'received' } });
    expect(queueRouting).toHaveBeenCalledTimes(2);
    expect((await store.readDoc('submission_quota', captureQuotaKey('koda'))).count).toBe(2);

    // Over the hour's limit it is still answered, and not handed over.
    const counter = await store.readDoc('submission_quota', captureQuotaKey('koda'));
    await store.upsertDoc('submission_quota', { ...counter, count: CANDIDATES_PER_HOUR });
    expect((await handlers.submit(post(IDEA), context, KODA)).status).toBe(200);
    expect(queueRouting).toHaveBeenCalledTimes(2);

    // Once decided it is never handed over again.
    const id = `candidate_${sent.body.receiptId}`;
    await store.upsertDoc(RECORDS, { ...(await store.readDoc(RECORDS, id, OWNER)), status: 'proposed' });
    await store.upsertDoc('submission_quota', { ...counter, count: 1 });
    await handlers.submit(post(IDEA), context, KODA);
    expect(queueRouting).toHaveBeenCalledTimes(2);
  });

  it('obeys "not for the brain", as a flag or in the words, and stores and counts nothing', async () => {
    const { store, handlers } = setup();
    for (const body of [
      { ...IDEA, notForBrain: true },
      { ...IDEA, text: 'Dinner plans for Friday. Not for the  Brain.' },
      { ...IDEA, text: 'Example reminder (not-for-the-brain)' },
      { ...IDEA, text: 'Example reminder, not for brain' },
      { ...IDEA, text: 'NOT_FOR_THE_BRAIN example' },
      { notForBrain: true },
    ]) {
      const res = parse(await handlers.submit(post(body), context, KODA));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, stored: false, reason: 'not-for-the-brain' });
    }
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('refuses a capture that does not say whose words it is, and stores nothing', async () => {
    const { store, handlers } = setup();
    for (const authorship of [undefined, null, '', 'mine']) {
      const res = parse(await handlers.submit(post({ ...IDEA, authorship }), context, KODA));
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^authorship (is required|must be one of).*ai-written/);
    }
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('keeps the first capture when the same source and words come again with another address, and says duplicate', async () => {
    const { store, handlers } = setup();
    const first = parse(await handlers.submit(post(IDEA), context, KODA));
    const again = parse(
      await handlers.submit(post({ ...IDEA, kind: 'saved-url', url: 'https://example.com/a' }), context, KODA),
    );
    expect(again.body).toMatchObject({ duplicate: true, receiptId: first.body.receiptId });
    const kept = await store.readDoc(RECORDS, `candidate_${first.body.receiptId}`, OWNER);
    expect(kept).toMatchObject({ kind: 'idea', url: null });
    // A new source id is how a correction is sent.
    const corrected = await handlers.submit(
      post({ ...IDEA, sourceId: 'msg-0001-b', kind: 'saved-url', url: 'https://example.com/a' }),
      context,
      KODA,
    );
    expect(corrected.status).toBe(202);
  });

  it('refuses a field it does not know, so no tag, note id or status can be set by the caller', async () => {
    const { store, handlers } = setup();
    for (const extra of [{ tags: ['example'] }, { noteId: 'n1' }, { status: 'admitted' }, { decision: {} }]) {
      const res = parse(await handlers.submit(post({ ...IDEA, ...extra }), context, KODA));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID');
    }
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('refuses a saved-url with no address, an address that is not http(s), and text that is too long', async () => {
    const { handlers } = setup();
    const cases = [
      { ...IDEA, kind: 'saved-url' },
      { ...IDEA, kind: 'saved-url', url: 'javascript:alert(1)' },
      { ...IDEA, url: 'https://user:pass@example.com/' },
      { ...IDEA, text: 'x'.repeat(MAX_CANDIDATE_TEXT_BYTES + 1) },
      { ...IDEA, sourceId: '../etc' },
      { ...IDEA, kind: 'tag' },
      { ...IDEA, capturedAt: '2027-02-01T00:00:00Z' },
      { ...IDEA, capturedAt: 'Dec 1 2020' },
      { ...IDEA, capturedAt: '1970-01-01T00:00:00Z' },
    ];
    for (const body of cases) {
      const res = await handlers.submit(post(body), context, KODA);
      expect([400, 413]).toContain(res.status);
    }
  });

  it('answers 404 and stores nothing while the Second Brain is not switched on for the site', async () => {
    for (const env of [{}, { ...ENV, BRAIN_ENABLED: 'false' }, { ...ENV, BRAIN_OWNER_OID: '' }]) {
      const { store, handlers } = setup({ env });
      const res = parse(await handlers.submit(post(IDEA), context, KODA));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('UNAVAILABLE');
      expect(store.createDoc).not.toHaveBeenCalled();
    }
  });

  it('has its own hourly limit per key, apart from the per-minute one', async () => {
    const { handlers } = setup();
    for (let i = 0; i < CANDIDATES_PER_HOUR; i += 1) {
      const res = await handlers.submit(post({ ...IDEA, sourceId: `msg-${i}` }), context, KODA);
      expect(res.status).toBe(202);
    }
    const over = parse(await handlers.submit(post({ ...IDEA, sourceId: 'msg-over' }), context, KODA));
    expect(over.status).toBe(429);
    expect(over.headers['Retry-After']).toBeTruthy();
    // Another key has its own count.
    const other = await handlers.submit(post({ ...IDEA, sourceId: 'msg-over' }), context, authFor('hermes'));
    expect(other.status).toBe(202);
  });

  it('stores exactly the hour\'s limit when more arrive at once', async () => {
    const { store, handlers } = setup();
    // The counter's real step: one compare-and-increment on the stored document.
    store.incrementIf = vi.fn(async (container, id, { conditionValues: { windowFloor, limit } }) => {
      const doc = store.docs.get(`${container}/${id}`);
      if (!doc) throw Object.assign(new Error('not found'), { code: 404 });
      if (!(doc.windowStartMs > windowFloor && doc.count < limit)) throw Object.assign(new Error('full'), { code: 412 });
      doc.count += 1;
    });
    const answers = await Promise.all(
      Array.from({ length: 100 }, (_, i) => handlers.submit(post({ ...IDEA, sourceId: `burst-${i}` }), context, KODA)),
    );
    const count = (status) => answers.filter((res) => res.status === status).length;
    expect([count(202), count(429)]).toEqual([CANDIDATES_PER_HOUR, 100 - CANDIDATES_PER_HOUR]);
    expect(store.createDoc.mock.calls.filter(([container]) => container === RECORDS)).toHaveLength(CANDIDATES_PER_HOUR);
  });

  it('keeps a capture that could not be handed to the router, and still answers 202', async () => {
    const queueRouting = vi.fn(async () => {
      throw new Error('queue down');
    });
    const { handlers } = setup({ queueRouting });
    const res = await handlers.submit(post(IDEA), context, KODA);
    expect(res.status).toBe(202);
  });

  it('answers a fixed sentence, never the error, when the store fails', async () => {
    const { store, handlers } = setup();
    store.createDoc.mockImplementation(async (container, doc) => {
      if (container === RECORDS) throw new Error(`secret detail ${doc.text}`);
    });
    const res = parse(await handlers.submit(post(IDEA), context, KODA));
    expect(res.status).toBe(500);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(JSON.stringify(res.body)).not.toContain('secret detail');
  });
});

describe('GET brain/candidates/{receiptId}', () => {
  it('answers where the capture stands and why, and nothing the router keeps beside it', async () => {
    const { store, handlers } = setup();
    const sent = parse(await handlers.submit(post(IDEA), context, KODA));
    const id = `candidate_${sent.body.receiptId}`;
    const doc = await store.readDoc(RECORDS, id, OWNER);
    await store.replaceDocIfMatch(RECORDS, {
      ...doc,
      status: 'admitted',
      decision: {
        reason: 'fits-existing-tag',
        decidedAt: '2026-12-29T10:05:00.000Z',
        noteId: 'note-example',
        tags: ['example-tag'],
      },
    });
    const res = parse(await handlers.status(get(sent.body.receiptId), context, KODA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      receiptId: sent.body.receiptId,
      status: 'admitted',
      reason: 'fits-existing-tag',
      receivedAt: NOW.toISOString(),
      decidedAt: '2026-12-29T10:05:00.000Z',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/note-example|example-tag|landing zones/);
  });

  it('answers no reason that is not on the fixed list, so router text cannot reach the agent', async () => {
    const { store, handlers } = setup();
    const sent = parse(await handlers.submit(post(IDEA), context, KODA));
    const doc = await store.readDoc(RECORDS, `candidate_${sent.body.receiptId}`, OWNER);
    await store.replaceDocIfMatch(RECORDS, {
      ...doc,
      status: 'admitted',
      decision: { reason: 'joined the note Example private title', decidedAt: '2026-12-29T10:05:00.000Z' },
    });
    const res = parse(await handlers.status(get(sent.body.receiptId), context, KODA));
    expect(res.body.reason).toBeNull();
  });

  it('answers 404 for a receipt another key was given, as for one that does not exist', async () => {
    const { handlers } = setup();
    const sent = parse(await handlers.submit(post(IDEA), context, KODA));
    const other = parse(await handlers.status(get(sent.body.receiptId), context, authFor('hermes')));
    const missing = parse(await handlers.status(get(`cap_${'0'.repeat(40)}`), context, KODA));
    expect(other.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(other.body).toEqual(missing.body);
  });

  it('cannot be used to read a note: an id that is not a receipt is refused before any read', async () => {
    const { store, handlers } = setup({
      initial: { [`${RECORDS}/note-1`]: { id: 'note-1', ownerId: OWNER, type: 'note', title: 'Private', body: 'x' } },
    });
    for (const receiptId of ['note-1', 'state', '../note-1', `candidate_cap_${'0'.repeat(40)}`]) {
      const res = await handlers.status(get(receiptId), context, KODA);
      expect(res.status).toBe(404);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
  });
});

describe('the candidate store', () => {
  it('reads and writes candidates only, never another kind of brain document', async () => {
    const store = memoryStore({
      [`${RECORDS}/note-1`]: { id: 'note-1', ownerId: OWNER, type: 'note' },
      [`${RECORDS}/candidate_fake`]: { id: 'candidate_fake', ownerId: OWNER, type: 'note' },
    });
    const candidates = createCandidateStore(store, OWNER);
    expect(Object.keys(candidates).sort()).toEqual(['create', 'read']);
    expect(await candidates.read('note-1')).toBeNull();
    expect(await candidates.read('candidate_fake')).toBeNull();
    await expect(candidates.create({ id: 'note-2', type: 'note' })).rejects.toThrow();
    await expect(candidates.create({ id: 'candidate_x', type: 'note' })).rejects.toThrow();
  });

  it('a note cannot take a candidate id, so the two can never collide', () => {
    expect(() =>
      validateRecord({ id: 'candidate_cap_1', type: 'note', title: 'Example', body: '' }),
    ).toThrow(/reserved/);
  });
});

describe('validateCandidate', () => {
  it('fills the defaults and keeps the capture time it was given', () => {
    expect(validateCandidate({ ...IDEA, capturedAt: '2026-12-28T08:00:00Z' }, { now: NOW })).toEqual({
      text: IDEA.text,
      sourceId: 'msg-0001',
      kind: 'idea',
      authorship: 'owner-words',
      url: null,
      capturedAt: '2026-12-28T08:00:00.000Z',
    });
  });
});
