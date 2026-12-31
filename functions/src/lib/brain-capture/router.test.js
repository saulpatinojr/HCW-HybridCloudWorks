import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { BrainError, RECORDS, validateRecord } from '../brain/model.js';
import { buildCandidateDocument, contentHash, presentReceipt, receiptIdFor } from './candidate.js';
import { sourceNoteId } from './decide.js';
import { ROUTER_SETTINGS_ID, createCaptureRouter } from './router.js';
import { CLAIM_HOLDS_MS, RouteLaterError, hashIndexId } from './same-words.js';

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

function setup({ now = () => NOW, readPage = null } = {}) {
  const store = memoryStore();
  const repo = memoryRepo();
  const sources = { indexItem: vi.fn(async () => {}) };
  const router = createCaptureRouter({ store, repo, sources, ownerId: OWNER, readPage, now });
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
    expect(note.properties.capture.containsAiWritten).toBe(true);
  });

  it('says whose words each later capture is, and marks the note once any of it is AI-written', async () => {
    const { store, repo, router } = setup();
    const noteId = sourceNoteId('koda', 'msg-0001');
    await router.route(await capture(store, { text: STRONG }));
    expect(repo.notes.get(noteId).properties.capture.containsAiWritten).toBeUndefined();
    await router.route(await capture(store, { text: 'More on Ansible playbooks and GitOps.', authorship: 'lightly-cleaned' }));
    await router.route(await capture(store, { text: 'A summary of Terraform and DevOps for the example.', authorship: 'ai-written' }));
    const note = repo.notes.get(noteId);
    expect(note.body).toContain("## Added 2026-12-29\n\n> The owner's words, lightly cleaned.\n\nMore on Ansible");
    expect(note.body).toContain("## Added 2026-12-29\n\n> AI-written: not the owner's own words.\n\nA summary of Terraform");
    expect(note.properties.capture.containsAiWritten).toBe(true);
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

  it('makes one note when the first note is saved between the two reads of a repeat', async () => {
    const { store, repo, router } = setup();
    const a = await capture(store, { text: STRONG, sourceId: 'msg-a' });
    const b = await capture(store, { text: STRONG, sourceId: 'msg-b' });
    // The first capture has claimed the words and has not saved its note yet.
    const noteA = sourceNoteId('koda', 'msg-a');
    const at = NOW.toISOString();
    const hash = contentHash(STRONG);
    await store.createDoc(RECORDS, { id: hashIndexId(hash), ownerId: OWNER, type: 'capture-index', contentHash: hash, noteId: noteA, candidateId: a, createdAt: at, claimedAt: at });
    const readNote = repo.read.getMockImplementation();
    repo.read.mockImplementation(async (id) => {
      const found = await readNote(id);
      if (id === noteA && !found && !repo.notes.size) {
        repo.read.mockImplementation(readNote);
        await router.route(a);
      }
      return found;
    });
    await expect(router.route(b)).rejects.toBeInstanceOf(RouteLaterError);
    expect(await router.route(b)).toEqual({ outcome: 'admitted' });
    expect([...repo.notes.keys()]).toEqual([noteA]);
  });

  it('takes over from a first capture whose job died, once its claim is old, and the first joins it later', async () => {
    let clock = NOW.getTime();
    const { store, repo, router } = setup({ now: () => new Date(clock) });
    const a = await capture(store, { text: STRONG, sourceId: 'msg-a' });
    const b = await capture(store, { text: STRONG, sourceId: 'msg-b' });
    repo.commit.mockRejectedValueOnce(new Error('store down'));
    await expect(router.route(a)).rejects.toThrow('store down');
    await expect(router.route(b)).rejects.toBeInstanceOf(RouteLaterError);

    clock += CLAIM_HOLDS_MS;
    expect(await router.route(b)).toEqual({ outcome: 'admitted' });
    expect(await router.route(a)).toEqual({ outcome: 'admitted' });
    expect([...repo.notes.keys()]).toEqual([sourceNoteId('koda', 'msg-b')]);
  });

  it('remembers the words of a later capture too, so they join the note they are on', async () => {
    const { store, repo, router } = setup();
    const later = 'More on Ansible playbooks and GitOps for the example.';
    await router.route(await capture(store, { text: STRONG }));
    await router.route(await capture(store, { text: later }));
    expect(await router.route(await capture(store, { text: later, sourceId: 'msg-0099' }))).toEqual({ outcome: 'admitted' });
    expect(repo.notes.size).toBe(1);
    expect(repo.notes.get(sourceNoteId('koda', 'msg-0001')).body.match(/Ansible playbooks/g)).toHaveLength(1);
  });

  it('holds a capture when the owner archives the note during the save', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const noteId = sourceNoteId('koda', 'msg-0001');
    repo.commit.mockImplementationOnce(async () => {
      repo.notes.set(noteId, { ...repo.notes.get(noteId), archived: true, version: 2 });
      throw new BrainError(412, 'CONFLICT', 'This item changed.');
    });
    const second = await capture(store, { text: 'More on Ansible playbooks and GitOps for the example.' });
    expect(await router.route(second)).toEqual({ outcome: 'proposed' });
    expect((await read(store, second)).decision).toMatchObject({ reason: 'held-for-owner', noteId: null, relatedNoteId: noteId });
  });

  it('tries again, and records no note, when the owner erases the note during the save', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    repo.commit.mockImplementationOnce(async () => {
      repo.notes.clear();
      throw new BrainError(412, 'CONFLICT', 'This item changed.');
    });
    const second = await capture(store, { text: 'More on Ansible playbooks and GitOps for the example.' });
    await expect(router.route(second)).rejects.toThrow(/erased/);
    expect((await read(store, second)).status).toBe('received');
  });

  it('puts an address in the text when the note\'s list of links is full', async () => {
    const { store, repo, router } = setup();
    await router.route(await capture(store, { text: STRONG }));
    const noteId = sourceNoteId('koda', 'msg-0001');
    const urls = Array.from({ length: 30 }, (_, i) => `https://example.com/${i}`);
    repo.notes.set(noteId, { ...repo.notes.get(noteId), urls });
    await router.route(await capture(store, { text: 'Ansible and GitOps, a saved page.', kind: 'saved-url', url: 'https://example.com/last' }));
    const note = repo.notes.get(noteId);
    expect(note.urls).toEqual(urls);
    expect(note.body.endsWith('https://example.com/last')).toBe(true);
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

describe('capture router: the page of a saved link', () => {
  const LINK = { text: 'Worth keeping for later.', kind: 'saved-url', url: 'https://news.example/post/42' };
  const PAGE = 'Terraform modules with GitHub Actions\nPrivate page words.';
  const allow = (store) => store.createDoc(RECORDS, { id: ROUTER_SETTINGS_ID, type: ROUTER_SETTINGS_ID, ownerId: OWNER, readPages: true });
  const routed = async (fields, { allowed = true, page = PAGE } = {}) => {
    const readPage = vi.fn(async () => page);
    const all = setup({ readPage });
    if (allowed) await allow(all.store);
    const id = await capture(all.store, fields);
    return { ...all, readPage, result: await all.router.route(id), doc: await read(all.store, id) };
  };

  it('reads no page until the owner switches it on', async () => {
    const { readPage, result } = await routed(LINK, { allowed: false });
    expect(readPage).not.toHaveBeenCalled();
    expect(result).toEqual({ outcome: 'proposed' });
  });

  it('admits a link whose page fits a tag, says so in the version, and writes none of the page into the note', async () => {
    const { repo, readPage, result, doc } = await routed(LINK);
    expect(readPage.mock.calls).toEqual([[LINK.url]]);
    expect(result).toEqual({ outcome: 'admitted' });
    expect(doc.decision).toMatchObject({ tags: ['topic/devops'], version: 'capture-rules-1-page' });
    const note = repo.notes.get(sourceNoteId('koda', 'msg-0001'));
    expect(note.tags).toEqual(['capture', 'topic/devops']);
    expect(note.properties.capture.rules).toBe('capture-rules-1-page');
    expect(JSON.stringify([note, doc])).not.toMatch(/Private page|modules with/i);
  });

  it('decides on the capture\'s own words when the page gives nothing', async () => {
    const { result, doc } = await routed(LINK, { page: '' });
    expect(result).toEqual({ outcome: 'proposed' });
    expect(doc.decision).toMatchObject({ reason: 'new-area', version: 'capture-rules-1' });
  });

  it.each([
    ['on its own note', 'msg-0001', 'capture-rules-1-page'],
    ['on a note that had the same words', 'msg-0009', 'capture-rules-1'],
    ['too short to keep by its own words', 'msg-0009', 'capture-rules-1', { text: 'Ok.', url: 'https://x.example/' }],
  ])('keeps a capture %s when the decision was not saved and the page is gone on the next try', async (_what, sourceId, version, short = {}) => {
    const link = { ...LINK, ...short };
    const readPage = vi.fn(async () => PAGE);
    const { store, repo, router } = setup({ readPage });
    await allow(store);
    const first = await capture(store, link);
    await router.route(first);
    const own = sourceId === 'msg-0001';
    const id = own ? first : await capture(store, { ...link, sourceId });
    if (own) await store.upsertDoc(RECORDS, { ...(await read(store, id)), status: 'received', decision: null });
    else {
      store.fail(RECORDS, id, 'replaceDocIfMatch', new Error('store down'));
      await expect(router.route(id)).rejects.toThrow('store down');
    }
    const saves = repo.commit.mock.calls.length;
    readPage.mockResolvedValue('');
    expect(await router.route(id)).toEqual({ outcome: 'admitted' });
    expect((await read(store, id)).decision).toMatchObject({ noteId: sourceNoteId('koda', 'msg-0001'), version });
    expect(repo.commit).toHaveBeenCalledTimes(saves);
  });

  it('makes two notes of two links saved with the same short words, each under its own page\'s tag', async () => {
    const readPage = vi.fn(async (url) => (url.endsWith('/a/1') ? 'Terraform modules with GitHub Actions' : 'Kubernetes clusters and Helm charts'));
    const { store, repo, router } = setup({ readPage });
    await allow(store);
    const link = (path, sourceId) => capture(store, { ...LINK, text: 'Saved for later reading.', url: `https://news.example${path}`, sourceId });
    const [a, b, again] = [await link('/a/1', 'msg-0001'), await link('/b/2', 'msg-0002'), await link('/a/1', 'msg-0003')];
    for (const id of [a, b, again]) await router.route(id);
    expect(repo.notes.size).toBe(2);
    for (const [id, tag, url] of [[a, 'topic/devops', '/a/1'], [b, 'topic/kubernetes', '/b/2']]) {
      const { decision } = await read(store, id);
      expect(decision.tags).toEqual([tag]);
      expect(repo.notes.get(decision.noteId)).toMatchObject({ tags: ['capture', tag], urls: [`https://news.example${url}`] });
    }
    // The same link again is the same thing, and joins its note.
    expect((await read(store, again)).decision.noteId).toBe(sourceNoteId('koda', 'msg-0001'));
  });

  it.each([
    ['a link strong enough on its own words', { ...LINK, text: STRONG }],
    ['a capture that is not a saved link', { ...LINK, kind: 'idea' }],
  ])('asks for no page for %s', async (_what, fields) => {
    expect((await routed(fields)).readPage).not.toHaveBeenCalled();
  });
});
