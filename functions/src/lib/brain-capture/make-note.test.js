/**
 * The owner makes a held capture a note (#2476), over an in-memory store and
 * a brain repository with the real one's version check. Everything said here
 * is invented for the test.
 */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { BrainError, RECORDS, validateRecord } from '../brain/model.js';
import { buildCandidateDocument, contentHash, receiptIdFor } from './candidate.js';
import { sourceNoteId } from './decide.js';
import { makeNote, receiptNoteId } from './make-note.js';
import { createCaptureRouter } from './router.js';
import { hashIndexId, wordsHash } from './same-words.js';

// Placeholder ids only: this repository is public.
const OWNER = '00000000-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-31T10:00:00.000Z');
const STRONG = 'Terraform modules and GitHub Actions for an example landing zone.';
const MIDDLE = 'A passing thought about Terraform for the example project.';
const AREA = 'Sourdough starter timing: sourdough needs warmth and flour.';
const OWN = sourceNoteId('koda', 'msg-0001');

function setup({ now = () => NOW } = {}) {
  const store = memoryStore();
  const notes = new Map();
  const repo = {
    read: vi.fn(async (id) => notes.get(id) || null),
    commit: vi.fn(async (record, { version }) => {
      if ((notes.get(record.id)?.version || 0) !== version) throw new BrainError(412, 'CONFLICT', 'This item changed.');
      const saved = { ...validateRecord(record), version: version + 1 };
      notes.set(record.id, saved);
      return saved;
    }),
  };
  const sources = { indexItem: vi.fn(async () => {}) };
  const router = createCaptureRouter({ store, repo, sources, ownerId: OWNER, now });
  const deps = { store, ownerId: OWNER, notes: { repo, sources }, now };
  /** Store a capture, let the router decide it, and answer its id. */
  const routed = async (text, { sourceId = 'msg-0001', agent = 'koda', authorship = 'owner-words', url = null } = {}) => {
    const hash = contentHash(text);
    const receiptId = receiptIdFor(agent, sourceId, hash);
    const doc = buildCandidateDocument(
      { text, sourceId, kind: url ? 'saved-url' : 'idea', authorship, url, capturedAt: NOW.toISOString() },
      { agentId: agent, receiptId, hash, now: NOW },
    );
    await store.createDoc(RECORDS, { ...doc, ownerId: OWNER });
    await router.route(doc.id);
    return doc.id;
  };
  const read = (id) => store.readDoc(RECORDS, id, OWNER);
  return { store, notes, repo, sources, router, routed, read, make: (id, tags = []) => makeNote(deps, id, tags) };
}
const changed = () => Object.assign(new Error('changed'), { code: 412 });

describe('make a held capture a note', () => {
  it('writes a private note with the tags the owner picked, and keeps the link and the history on the capture', async () => {
    const { notes, sources, routed, read, make } = setup();
    const id = await routed(MIDDLE);
    expect(await make(id, ['topic/devops', 'topic/ai'])).toMatchObject({ made: true, joined: false });
    const note = notes.get(OWN);
    expect(note).toMatchObject({ body: MIDDLE, inbox: true, tags: ['capture', 'topic/devops', 'topic/ai'] });
    // Only the tag the rules had read has words; the other is the owner's own pick.
    expect(note.properties.capture).toMatchObject({ decision: 'made-by-owner', authorship: 'owner-words', why: { 'topic/devops': ['terraform'] } });
    expect(sources.indexItem).toHaveBeenCalledTimes(1);
    const doc = await read(id);
    expect(doc).toMatchObject({ status: 'admitted', decision: { reason: 'made-by-owner', noteId: OWN, tags: ['topic/devops', 'topic/ai'] } });
    expect(doc.history.map((line) => [line.status, line.reason, line.by])).toEqual([
      ['proposed', 'middle-confidence', 'router'],
      ['admitted', 'made-by-owner', 'owner'],
    ]);
  });

  it('makes a rescued capture a note, with no tag when none was picked', async () => {
    const { notes, router, routed, make } = setup();
    const id = await routed('ok thanks');
    await router.rescue(id);
    await make(id);
    expect(notes.get(OWN)).toMatchObject({ body: 'ok thanks', tags: ['capture'] });
  });

  it('says so at the top when an AI wrote the words', async () => {
    const { notes, routed, make } = setup();
    await make(await routed(MIDDLE, { authorship: 'ai-written' }));
    expect(notes.get(OWN).body).toMatch(/^> AI-written capture/);
  });

  it('changes nothing on a second press, whatever tags it carries', async () => {
    const { store, notes, repo, routed, read, make } = setup();
    const id = await routed(MIDDLE);
    await make(id, ['topic/devops']);
    const [note, doc] = [notes.get(OWN), await read(id)];
    const writes = store.replaceDocIfMatch.mock.calls.length;
    expect(await make(id, ['topic/ai'])).toEqual({ doc, made: false, joined: false });
    expect(repo.commit).toHaveBeenCalledTimes(1);
    expect(store.replaceDocIfMatch.mock.calls).toHaveLength(writes);
    expect(notes.get(OWN)).toEqual(note);
  });

  it('makes one note of two presses at the same moment', async () => {
    const { notes, routed, make } = setup();
    const id = await routed(MIDDLE);
    const presses = await Promise.allSettled([make(id, ['topic/devops']), make(id, ['topic/ai'])]);
    expect(presses.filter(({ value }) => value?.made)).toHaveLength(1);
    expect(notes.size).toBe(1);
    expect(notes.get(OWN)).toMatchObject({ version: 1, body: MIDDLE });
  });

  it('finishes a press that stopped after the note was saved, and adds nothing twice', async () => {
    const { store, notes, routed, read, make } = setup();
    const id = await routed(MIDDLE);
    store.fail(RECORDS, id, 'replaceDocIfMatch', new Error('stopped'));
    await expect(make(id, ['topic/devops'])).rejects.toThrow('stopped');
    expect((await read(id)).status).toBe('proposed');
    // The note has the first press's tag, and that is what the capture says.
    expect((await make(id, ['topic/ai'])).doc.decision).toMatchObject({ noteId: OWN, tags: ['topic/devops'] });
    expect(notes.size).toBe(1);
    expect(notes.get(OWN).version).toBe(1);
  });

  it('asks for another try when the capture changed under it and is not a note', async () => {
    const { store, routed, make } = setup();
    const id = await routed(MIDDLE);
    store.fail(RECORDS, id, 'replaceDocIfMatch', changed());
    await expect(make(id)).rejects.toMatchObject({ status: 409, code: 'BUSY' });
  });
});

describe('which note it becomes', () => {
  it('gets its own note when another capture of its source has one', async () => {
    const { notes, routed, make } = setup();
    await routed(STRONG);
    const id = await routed(MIDDLE);
    const { doc } = await make(id);
    expect(doc.decision.noteId).toBe(receiptNoteId(doc.receiptId));
    expect(notes.get(doc.decision.noteId).body).toBe(MIDDLE);
    expect(notes.get(OWN).body).toBe(STRONG);
  });

  it('gets its own note when the one with its words is archived, and a later repeat joins the new one', async () => {
    const { notes, routed, make } = setup();
    await routed(STRONG);
    notes.set(OWN, { ...notes.get(OWN), archived: true });
    const id = await routed(STRONG, { sourceId: 'msg-0002' });
    const { doc, joined } = await make(id, ['topic/devops']);
    expect(joined).toBe(false);
    expect(doc.decision.noteId).toBe(sourceNoteId('koda', 'msg-0002'));
    expect(notes.get(OWN)).toMatchObject({ version: 1, archived: true });
    await routed(STRONG, { sourceId: 'msg-0003' });
    expect(notes.size).toBe(2);
    expect(notes.get(doc.decision.noteId).body).toContain('Seen again');
  });

  it('joins the note that has the same words, which keeps its own tags', async () => {
    const { notes, routed, make } = setup();
    const [first, second] = [await routed(AREA), await routed(AREA, { sourceId: 'msg-0002' })];
    await make(first, ['topic/ai']);
    const { doc, made, joined } = await make(second, ['topic/devops']);
    expect({ made, joined }).toEqual({ made: true, joined: true });
    expect(doc.decision).toMatchObject({ noteId: OWN, tags: ['topic/ai'] });
    expect(notes.size).toBe(1);
    expect(notes.get(OWN).tags).toEqual(['capture', 'topic/ai']);
    expect(notes.get(OWN).body).toContain('Seen again');
  });

  it.each([
    ['the second', '/b/2'],
    ['the first', '/a/1'],
  ])('makes two notes of two different links saved with the same words, and a repeat of %s joins its own', async (_which, third) => {
    const { notes, routed, make } = setup();
    const link = (path, sourceId) => routed('Saved for later reading.', { sourceId, url: `https://news.example${path}` });
    const ids = [await link('/a/1', 'msg-0001'), await link('/b/2', 'msg-0002'), await link(third, 'msg-0003')];
    const made = [];
    for (const id of ids) made.push(await make(id));
    expect(made.map(({ joined }) => joined)).toEqual([false, false, true]);
    expect([...notes.values()].map(({ urls }) => urls)).toEqual([['https://news.example/a/1'], ['https://news.example/b/2']]);
    expect(made[2].doc.decision.noteId).toBe(made[third === '/a/1' ? 0 : 1].doc.decision.noteId);
  });

  describe('when the words were remembered by their text alone, before the link counted', () => {
    const TEXT = 'Saved for later reading.';
    const A = 'https://news.example/a/1';
    /** One link that is a note, with its record moved to the older name. */
    async function before(url = A) {
      const all = setup();
      await all.make(await all.routed(TEXT, { url })); // a strong link is a note already, and that is fine
      const [now, then] = [wordsHash({ text: TEXT, url, contentHash: contentHash(TEXT) }), contentHash(TEXT)].map(hashIndexId);
      const record = await all.read(now);
      all.store.docs.delete(`${RECORDS}/${now}`);
      await all.store.createDoc(RECORDS, { ...record, id: then, contentHash: contentHash(TEXT) });
      return { ...all, older: () => all.read(then) };
    }

    it('joins the note of the same link, and leaves the older record as it was', async () => {
      const { notes, routed, make, older } = await before();
      const record = await older();
      const { joined, doc } = await make(await routed(TEXT, { url: A, sourceId: 'msg-0002' }));
      expect({ joined, noteId: doc.decision.noteId }).toEqual({ joined: true, noteId: OWN });
      expect(notes.size).toBe(1);
      expect(await older()).toEqual(record);
    });

    it('joins it from the router too, when the link alone is strong enough to be admitted', async () => {
      const STRONG_LINK = 'https://news.example/terraform/github-actions';
      const { notes, routed, read } = await before(STRONG_LINK);
      const doc = await read(await routed(TEXT, { url: STRONG_LINK, sourceId: 'msg-0002' }));
      expect(doc).toMatchObject({ status: 'admitted', decision: { noteId: OWN } });
      expect(notes.size).toBe(1);
    });

    it('gives a different link its own note', async () => {
      const { notes, routed, make } = await before();
      const { joined } = await make(await routed(TEXT, { url: 'https://news.example/b/2', sourceId: 'msg-0002' }));
      expect(joined).toBe(false);
      expect(notes.size).toBe(2);
    });

    it('moves the words to a new note when the older one is archived, and the next repeat joins that', async () => {
      const { notes, routed, make } = await before();
      notes.set(OWN, { ...notes.get(OWN), archived: true });
      const again = (sourceId) => routed(TEXT, { url: A, sourceId }).then((id) => make(id));
      const second = await again('msg-0002');
      const third = await again('msg-0003');
      expect([second.joined, third.joined]).toEqual([false, true]);
      expect(third.doc.decision.noteId).toBe(second.doc.decision.noteId);
      expect(notes.size).toBe(2);
    });
  });

  it.each([
    ['is erased', (notes) => notes.delete(OWN)],
    ['keeps changing', () => {}],
  ])('asks for another try, and leaves the capture held, when the note it joins %s under the save', async (_what, meanwhile) => {
    const { notes, repo, routed, read, make } = setup();
    const [first, second] = [await routed(AREA), await routed(AREA, { sourceId: 'msg-0002' })];
    await make(first);
    const { body } = notes.get(OWN);
    repo.commit.mockImplementation(async () => {
      meanwhile(notes);
      throw new BrainError(412, 'CONFLICT', 'This item changed.');
    });
    await expect(make(second)).rejects.toMatchObject({ status: 409, code: 'BUSY' });
    expect((await read(second)).status).toBe('proposed');
    if (notes.size) expect(notes.get(OWN).body).toBe(body);
  });

  it('makes a second capture with the same words wait while the first one\'s note is being saved', async () => {
    let at = NOW.getTime();
    const { notes, repo, routed, make } = setup({ now: () => new Date((at += 1000)) });
    const [first, second] = [await routed(AREA), await routed(AREA, { sourceId: 'msg-0002' })];
    const save = repo.commit.getMockImplementation();
    let during;
    repo.commit.mockImplementationOnce(async (...args) => {
      during = await make(second).catch((error) => error);
      return save(...args);
    });
    await make(first);
    expect(during).toMatchObject({ status: 409, code: 'BUSY' });
    expect((await make(second)).joined).toBe(true);
    expect(notes.size).toBe(1);
  });

  it('does not add itself to another capture\'s note that took the id at the same moment', async () => {
    const { notes, repo, routed, make } = setup();
    const id = await routed(MIDDLE);
    const save = repo.commit.getMockImplementation();
    repo.commit.mockImplementationOnce(async (...args) => {
      repo.commit.mockImplementation(save);
      await routed(STRONG);
      return save(...args);
    });
    const { doc, joined } = await make(id, ['topic/ai']);
    expect(joined).toBe(false);
    expect(doc.decision).toMatchObject({ noteId: receiptNoteId(doc.receiptId), tags: ['topic/ai'] });
    expect(notes.get(OWN).body).toBe(STRONG);
    expect(notes.size).toBe(2);
  });

  it('finds the note of a stopped press when the source\'s own note was erased since', async () => {
    const { store, notes, routed, make } = setup();
    await routed(STRONG);
    const id = await routed(MIDDLE);
    store.fail(RECORDS, id, 'replaceDocIfMatch', new Error('stopped'));
    await expect(make(id)).rejects.toThrow('stopped');
    notes.delete(OWN);
    const { doc } = await make(id);
    expect([...notes.keys()]).toEqual([doc.decision.noteId]);
  });

  it('waits when another capture with the same words is half-way through', async () => {
    const { store, notes, routed, make } = setup();
    const id = await routed(AREA);
    const record = await store.readDoc(RECORDS, hashIndexId(contentHash(AREA)), OWNER);
    await store.upsertDoc(RECORDS, { ...record, candidateId: 'candidate_gone', noteId: 'capture-gone' });
    await expect(make(id)).rejects.toMatchObject({ status: 409, code: 'BUSY' });
    expect(notes.size).toBe(0);
  });
});
