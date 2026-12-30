import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { BrainError, RECORDS, validateRecord } from '../brain/model.js';
import { buildCandidateDocument, contentHash, presentReceipt, receiptIdFor } from './candidate.js';
import { ROUTER_SETTINGS_ID, RouteLaterError, createCaptureRouter, hashIndexId, sourceNoteId } from './router.js';

// Placeholder ids only: this repository is public.
const OWNER = '00000000-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-29T10:00:00.000Z');

/** A brain repository in memory with the real one's version check: a save over a stale version is a 412. */
function memoryRepo() {
  const notes = new Map();
  return {
    notes,
    read: vi.fn(async (id) => notes.get(id) || null),
    commit: vi.fn(async (record, { version, mutationId }) => {
      expect(mutationId).toMatch(/^[a-zA-Z0-9_-]{8,128}$/);
      const current = notes.get(record.id);
      if ((current?.version || 0) !== version) throw new BrainError(412, 'CONFLICT', 'This item changed.');
      const saved = { ...record, version: version + 1 };
      notes.set(record.id, saved);
      return saved;
    }),
  };
}

function setup() {
  const store = memoryStore();
  const repo = memoryRepo();
  const sources = { indexItem: vi.fn(async () => {}) };
  const router = createCaptureRouter({ store, repo, sources, ownerId: OWNER, now: () => NOW });
  return { store, repo, sources, router };
}

/** Store a capture as the intake route does, and answer its id. */
async function capture(store, { text, sourceId = 'msg-0001', agent = 'koda', kind = 'idea', authorship = 'owner-words', url = null }) {
  const hash = contentHash(text);
  const receiptId = receiptIdFor(agent, sourceId, hash);
  const doc = buildCandidateDocument(
    { text, sourceId, kind, authorship, url, capturedAt: NOW.toISOString() },
    { agentId: agent, receiptId, hash, now: NOW },
  );
  await store.createDoc(RECORDS, { ...doc, ownerId: OWNER });
  return doc.id;
}

const read = (store, id) => store.readDoc(RECORDS, id, OWNER);
const STRONG = 'Terraform modules and GitHub Actions for an example landing zone.';
const MIDDLE = 'A passing thought about Terraform for the example project.';

describe('capture router: the three outcomes', () => {
  it('admits a capture that fits a tag as a private note, through the brain repository, with its provenance', async () => {
    const { store, repo, sources, router } = setup();
    const id = await capture(store, { text: STRONG });
    expect(await router.route(id)).toEqual({ outcome: 'admitted' });

    const noteId = sourceNoteId('koda', 'msg-0001');
    const note = repo.notes.get(noteId);
    expect(() => validateRecord(note)).not.toThrow();
    expect(note).toMatchObject({ type: 'note', inbox: true, archived: false, tags: ['capture', 'topic/devops'] });
    expect(note.body).toBe(STRONG);
    expect(note.properties.capture).toMatchObject({
      inlet: 'agent:koda',
      kind: 'idea',
      authorship: 'owner-words',
      decision: 'fits-existing-tag',
      rules: 'capture-rules-1',
      tags: ['topic/devops'],
      captures: 1,
    });
    expect(sources.indexItem).toHaveBeenCalledTimes(1);

    const doc = await read(store, id);
    expect(doc.status).toBe('admitted');
    expect(doc.decision).toMatchObject({ reason: 'fits-existing-tag', noteId, tags: ['topic/devops'] });
    expect(doc.history).toEqual([{ at: NOW.toISOString(), status: 'admitted', reason: 'fits-existing-tag', by: 'router' }]);
  });

  it('holds a middle-confidence capture as proposed and writes no note: middle confidence never admits', async () => {
    const { store, repo, router } = setup();
    const id = await capture(store, { text: MIDDLE });
    expect(await router.route(id)).toEqual({ outcome: 'proposed' });
    expect(repo.commit).not.toHaveBeenCalled();
    expect((await read(store, id)).decision).toMatchObject({ reason: 'middle-confidence', tags: ['topic/devops'], noteId: null });
  });

  it('holds a plausible new area as proposed, with the words it might be about, and writes no note', async () => {
    const { store, repo, router } = setup();
    const id = await capture(store, { text: 'Sourdough starter timing: sourdough needs warmth and flour.' });
    expect(await router.route(id)).toEqual({ outcome: 'proposed' });
    expect(repo.commit).not.toHaveBeenCalled();
    expect((await read(store, id)).decision).toMatchObject({ reason: 'new-area', proposedTerms: ['sourdough', 'flour', 'starter'] });
  });

  it('drops a useless capture with its reason, keeps it for a rescue, and the rescue holds it (never admits)', async () => {
    const { store, repo, router } = setup();
    const id = await capture(store, { text: 'ok thanks' });
    expect(await router.route(id)).toEqual({ outcome: 'dropped' });
    expect((await read(store, id)).decision.reason).toBe('not-useful');

    expect(await router.rescue(id)).toBe(true);
    const rescued = await read(store, id);
    expect(rescued.status).toBe('proposed');
    expect(rescued.decision.reason).toBe('rescued');
    expect(rescued.history.map((h) => [h.status, h.by])).toEqual([
      ['dropped', 'router'],
      ['proposed', 'owner'],
    ]);
    expect(repo.commit).not.toHaveBeenCalled();
    // Only a dropped capture can be rescued.
    expect(await router.rescue(id)).toBe(false);
  });

  it('labels AI-written text as such at the top of the note', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG, authorship: 'ai-written' }));
    const note = repo.notes.get(sourceNoteId('koda', 'msg-0001'));
    expect(note.body.startsWith('> AI-written capture')).toBe(true);
    expect(note.properties.capture.authorshipLabel).toMatch(/AI-written/);
  });
});

describe('capture router: repeats are appended, never twins', () => {
  it('adds a later strong capture from the same source to the same note', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const second = await capture(store, { text: 'Follow-up: Ansible playbooks and GitOps for the same example.' });
    expect(await router.route(second)).toEqual({ outcome: 'admitted' });
    expect(repo.notes.size).toBe(1);
    const note = repo.notes.get(sourceNoteId('koda', 'msg-0001'));
    expect(note.body).toContain('## Added 2026-12-29');
    expect(note.body).toContain('Ansible playbooks');
    expect(note.properties.capture.captures).toBe(2);
    expect((await read(store, second)).decision.reason).toBe('duplicate-appended');
  });

  it('adds a "seen again" line when the same words arrive from another source', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const again = await capture(store, { text: STRONG.toUpperCase(), sourceId: 'msg-0099', agent: 'hermes' });
    expect(await router.route(again)).toEqual({ outcome: 'admitted' });
    expect(repo.notes.size).toBe(1);
    const note = repo.notes.get(sourceNoteId('koda', 'msg-0001'));
    expect(note.body).toContain('- Seen again 2026-12-29 (idea, agent:hermes).');
    expect(note.body.match(/Terraform modules/g)).toHaveLength(1);
    // The other key is answered as for any admit: it learns nothing of what another key sent.
    expect((await read(store, again)).decision.reason).toBe('fits-existing-tag');
  });

  it('never carries weak or useless text into a note through a reused source id', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const weak = await capture(store, { text: MIDDLE });
    expect(await router.route(weak)).toEqual({ outcome: 'proposed' });
    expect((await read(store, weak)).decision).toMatchObject({ reason: 'middle-confidence', relatedNoteId: sourceNoteId('koda', 'msg-0001') });
    const useless = await capture(store, { text: 'ok' });
    expect(await router.route(useless)).toEqual({ outcome: 'dropped' });
    expect(repo.commit).toHaveBeenCalledTimes(1);
  });

  it('makes one note when two captures with the same words are routed at once', async () => {
    const { store, repo, router } = setup();
    const a = await capture(store, { text: STRONG, sourceId: 'msg-a' });
    const b = await capture(store, { text: STRONG, sourceId: 'msg-b' });
    const outcomes = await Promise.allSettled([router.route(a), router.route(b)]);
    // One is admitted; the other is told to try later (RouteLaterError) or appended.
    expect(repo.notes.size).toBe(1);
    const later = outcomes.find((o) => o.status === 'rejected');
    if (later) {
      expect(later.reason).toBeInstanceOf(RouteLaterError);
      const waiting = later === outcomes[0] ? a : b;
      expect(await router.route(waiting)).toEqual({ outcome: 'admitted' });
    }
    expect(repo.notes.size).toBe(1);
    expect([...repo.notes.values()][0].properties.capture.captures).toBe(2);
  });

  it('holds a strong repeat for the owner instead of writing to an archived note', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const noteId = sourceNoteId('koda', 'msg-0001');
    repo.notes.set(noteId, { ...repo.notes.get(noteId), archived: true });
    const second = await capture(store, { text: 'More on Ansible playbooks and GitOps for the example.' });
    expect(await router.route(second)).toEqual({ outcome: 'proposed' });
    expect((await read(store, second)).decision).toMatchObject({ reason: 'held-for-owner', relatedNoteId: noteId });
    expect(repo.commit).toHaveBeenCalledTimes(1);
  });

  it('holds a repeat that a full note cannot take whole, never cutting it away', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const noteId = sourceNoteId('koda', 'msg-0001');
    repo.notes.set(noteId, { ...repo.notes.get(noteId), body: 'x'.repeat(128 * 1024 - 10) });
    const second = await capture(store, { text: 'More on Ansible playbooks and GitOps for the example.' });
    expect(await router.route(second)).toEqual({ outcome: 'proposed' });
    expect((await read(store, second)).decision.reason).toBe('held-for-owner');
  });

  it('points a held repeat at the first capture with the same words', async () => {
    const { store, router } = setup();
    const first = await capture(store, { text: MIDDLE });
    await router.route(first);
    const again = await capture(store, { text: MIDDLE, sourceId: 'msg-0002' });
    expect(await router.route(again)).toEqual({ outcome: 'proposed' });
    expect((await read(store, again)).decision.recurrenceOf).toBe(first);
    expect((await read(store, hashIndexId(contentHash(MIDDLE)))).candidateId).toBe(first);
  });

  it('routes a capture once: a second delivery of the same job changes nothing', async () => {
    const { store, repo, router } = setup();
    const id = await capture(store, { text: STRONG });
    await router.route(id);
    expect(await router.route(id)).toEqual({ outcome: 'already-decided' });
    expect(repo.commit).toHaveBeenCalledTimes(1);
  });

  it('does not add the same capture to a note twice when a retried job finds its receipt already there', async () => {
    const { store, repo, router } = setup();
    const id = await capture(store, { text: STRONG });
    await router.route(id);
    // The decision write was lost: the capture still reads received.
    const doc = await read(store, id);
    await store.replaceDocIfMatch(RECORDS, { ...doc, status: 'received', decision: null, history: [] });
    expect(await router.route(id)).toEqual({ outcome: 'admitted' });
    expect(repo.commit).toHaveBeenCalledTimes(1);
    // And it records what the first save was, not a repeat.
    expect((await read(store, id)).decision).toMatchObject({ reason: 'fits-existing-tag', tags: ['topic/devops'] });
  });

  it('titles a note by its kind when the text gives no first sentence', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: ':\nTerraform and GitHub Actions modules for an example.' }));
    expect(repo.notes.get(sourceNoteId('koda', 'msg-0001')).title).toBe('Idea');
  });
});

describe('capture router: kill switch and boundaries', () => {
  it('routes nothing while the owner has paused it, and leaves the capture received', async () => {
    const { store, repo, router } = setup();
    await store.createDoc(RECORDS, { id: ROUTER_SETTINGS_ID, ownerId: OWNER, type: 'capture-settings', paused: true });
    const id = await capture(store, { text: STRONG });
    expect(await router.route(id)).toEqual({ outcome: 'paused' });
    expect((await read(store, id)).status).toBe('received');
    expect(repo.commit).not.toHaveBeenCalled();
  });

  it('routes only captures: a note id or a missing id is left alone', async () => {
    const { router, repo } = setup();
    expect(await router.route('note-1')).toEqual({ outcome: 'missing' });
    expect(await router.route('candidate_cap_0000')).toEqual({ outcome: 'missing' });
    expect(repo.commit).not.toHaveBeenCalled();
  });

  it('tells the agent only the reason and the time: no note id, tag or text reaches the receipt', async () => {
    const { store, router } = setup();
    const id = await capture(store, { text: STRONG });
    await router.route(id);
    const receipt = presentReceipt(await read(store, id));
    expect(Object.keys(receipt).sort()).toEqual(['decidedAt', 'reason', 'receiptId', 'receivedAt', 'status']);
    expect(JSON.stringify(receipt)).not.toMatch(/capture-|topic\/|Terraform/);
  });

  it('reserves its own record ids so no note can take them', () => {
    const base = { type: 'note', title: 'Example', body: '' };
    expect(() => validateRecord({ ...base, id: ROUTER_SETTINGS_ID })).toThrow(/reserved/);
    expect(() => validateRecord({ ...base, id: hashIndexId('a'.repeat(64)) })).toThrow(/reserved/);
  });
});
