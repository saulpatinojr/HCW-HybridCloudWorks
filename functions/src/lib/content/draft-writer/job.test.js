/**
 * The draft writer's job against an in-memory draft. Every article, note and
 * answer here is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { runWriteDraftJob, parseWriteDraftPayload } from './job.js';
import { readNotes } from './notes.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const now = () => NOW;
const PAGE = 'https://example.com/acme-widgets';
const LEARN = 'https://learn.microsoft.com/azure/acme';
const SECRET = 'The lid fell off in front of everyone.';

const block = (type, content) => `<module type="${type}" align="all">${content}</module>`;
const BLOCKS = [
  block('fact', 'Widgets are round.'),
  block('recommendation', 'Use two.'),
  block('callout', '{"eyebrow":"Did you know?","title":"Lids","body":"They fit."}'),
].join('\n\n');
const article = (extra = '') =>
  `## One\n\n${'Each region allows ten widgets before you ask for more. '.repeat(80)}\n\n## Two\n\n${extra}\n\n${BLOCKS}\n\n## TL;DR :)\n\nTen widgets.`;
const answer = (body = article()) => ({ title: 'Ten widgets is the limit', subtitle: 'What to do at ten.', tags: ['Azure', 'widgets'], body });

const draft = (request, extra = {}) => ({
  id: 'd1', _etag: 'e1', contentStatus: 'drafting', Live: false, draftOrigin: 'drafts', title: 'New draft', Title: 'New draft', Content: '',
  draftWriter: { request, answers: request.answers || {}, noteIds: request.noteIds || [], status: 'requested' },
  ...extra,
});
const withText = (body, request, extra = {}) => draft(request, { Content: body, content: body, postContent: body, ...extra });

function storeOf(doc) {
  let version = 1;
  const state = { doc: structuredClone(doc) };
  return {
    state,
    queryDocs: vi.fn(async () => []),
    readDoc: vi.fn(async (container, id) => (container === 'content' && id === state.doc.id ? structuredClone(state.doc) : null)),
    patchDoc: vi.fn(async (_container, _id, updates, { ifMatch } = {}) => {
      if (ifMatch && ifMatch !== state.doc._etag) throw Object.assign(new Error('changed'), { code: 412 });
      version += 1;
      state.doc = { ...state.doc, ...structuredClone(updates), _etag: `e${version}` };
      return structuredClone(state.doc);
    }),
  };
}

const config = {
  loadForgePrompts: async () => ({ masterPrompt: 'House rule.', extraBannedPhrases: [], styleRules: {} }),
  loadForgeProfile: async () => ({ wordSoup: '' }),
};
const page = { url: PAGE, markdown: `Widgets are limited to ten. [Docs](${LEARN})`, title: 'Acme widgets', description: 'About widgets' };

async function run(doc, { answers = [answer()], ...extra } = {}) {
  const store = storeOf(doc);
  const queue = [...answers];
  const ai = {
    generateJsonResponse: vi.fn(async () => {
      const next = queue.length > 1 ? queue.shift() : queue[0];
      if (next instanceof Error) throw next;
      return structuredClone(next);
    }),
    generateResearchedJsonResponse: vi.fn(async () => ({ json: { urls: [LEARN] }, cited: [] })),
  };
  const log = { log: vi.fn(), warn: vi.fn() };
  const deps = { store, ai, config, env: {}, job: { id: 'j1' }, now, log, scrapeToSource: vi.fn(async () => page), ...extra };
  const outcome = await runWriteDraftJob({ contentId: 'd1' }, deps).then((result) => ({ result }), (error) => ({ error }));
  return { ...outcome, store, ai, log, deps, stored: store.state.doc };
}

const WRITE = { mode: 'write', url: PAGE, answers: {}, noteIds: [], madeUpTitle: 'New draft' };
const IMPROVE = { mode: 'improve', url: null, answers: {}, noteIds: [] };

describe('writing from a web link', () => {
  it('fills an empty draft, and keeps where it came from off the article', async () => {
    const { stored, result } = await run(draft(WRITE));
    expect(stored.title).toBe('Ten widgets is the limit');
    expect(stored.Tags).toEqual(['azure', 'widgets']);
    expect(stored.postContent).toContain('## TL;DR :)');
    expect(stored.postContent).not.toContain('http');
    expect(stored.contentStatus).toBe('drafting');
    expect(stored.Live).toBe(false);
    // `sourceUrl` can appear in a public answer; the owner has not ticked this page.
    expect(stored.sourceUrl).toBeUndefined();
    expect(stored.draftWriter).toMatchObject({ status: 'complete', suggestion: null, source: { url: PAGE, links: [LEARN] } });
    expect(result).toEqual({ contentId: 'd1', mode: 'write', applied: true, issues: 0 });
  });

  it('keeps a title the owner typed', async () => {
    expect((await run(draft({ ...WRITE, madeUpTitle: undefined }))).stored.title).toBe('New draft');
    // Typed while the job waited its turn: the made-up title is no longer there to replace.
    const typed = draft(WRITE, { title: 'Mine', Title: 'Mine' });
    expect((await run(typed)).stored.title).toBe('Mine');
  });

  it('never writes over text: a draft with a body gets a suggestion', async () => {
    const { stored } = await run(withText('My own words.', WRITE));
    expect(stored.postContent).toBe('My own words.');
    expect(stored.draftWriter.suggestion.body).toContain('ten widgets');
  });

  it('never writes over text typed while it was working', async () => {
    const target = storeOf(draft(WRITE));
    const typed = { Content: 'Typed meanwhile.', content: 'Typed meanwhile.', postContent: 'Typed meanwhile.' };
    const ai = {
      generateJsonResponse: vi.fn(async () => {
        await target.patchDoc('content', 'd1', typed);
        return answer();
      }),
    };
    await runWriteDraftJob({ contentId: 'd1' }, { store: target, ai, config, env: {}, job: { id: 'j1' }, now, scrapeToSource: async () => page });
    const stored = target.state.doc;
    expect(stored.postContent).toBe('Typed meanwhile.');
    expect(stored.draftWriter.suggestion.title).toBe('Ten widgets is the limit');
  });

  it('says so when the page cannot be read, and changes nothing else', async () => {
    const { AuthoredError } = await import('../../http/error-response.js');
    const { error, stored } = await run(draft(WRITE), {
      scrapeToSource: vi.fn(async () => {
        throw new AuthoredError('Could not extract the article: the site refused.', { code: 'SCRAPE_FAILED' });
      }),
    });
    expect(error).toBeTruthy();
    expect(stored.Content).toBe('');
    expect(stored.draftWriter).toMatchObject({ status: 'failed', error: expect.stringContaining('Could not extract') });
  });
});

describe('the personal voice', () => {
  it('tells the model to write no story when the owner gave none, and sends one it wrote back', async () => {
    const made = answer(article('When I was testing this in my lab, it broke.'));
    const { ai, stored } = await run(draft(WRITE), { answers: [made, answer()] });
    expect(ai.generateJsonResponse).toHaveBeenCalledTimes(2);
    expect(ai.generateJsonResponse.mock.calls[0][0].systemPrompt).toContain('you were given none');
    expect(ai.generateJsonResponse.mock.calls[1][0].prompt).toContain('personal story or opinion that the author did not give');
    expect(stored.postContent).not.toMatch(/my lab/);
  });

  it('tells the owner when the story is still there after the second try', async () => {
    const made = answer(article('When I was testing this in my lab, it broke.'));
    const { stored } = await run(draft(WRITE), { answers: [made] });
    expect(stored.draftWriter.issues).toEqual([expect.stringContaining('personal story')]);
  });

  it('gives the owner’s answers to Foundry’s task only, and never to a log or the job’s result', async () => {
    const request = { ...WRITE, answers: { happened: SECRET } };
    const { ai, log, result } = await run(draft(request), { answers: [answer(article(`When I was on stage, ${SECRET}`))] });
    expect(ai.generateJsonResponse).toHaveBeenCalledTimes(1);
    const call = ai.generateJsonResponse.mock.calls[0][0];
    expect(call.feature).toBe('draftWriter');
    expect(call.prompt).toContain(SECRET);
    expect(call.systemPrompt).toContain('Do not add to it');
    expect(ai.generateResearchedJsonResponse).not.toHaveBeenCalled();
    const said = JSON.stringify([log.log.mock.calls, log.warn.mock.calls, result]);
    for (const words of [SECRET, 'Ten widgets', PAGE]) expect(said).not.toContain(words);
  });

  it('refuses notes while Second Brain is off for AI, before any page or model is asked', async () => {
    const { error, ai, deps } = await run(draft({ ...WRITE, noteIds: ['n1'] }));
    expect(error.message).toContain('switched off for AI');
    expect(ai.generateJsonResponse).not.toHaveBeenCalled();
    expect(deps.scrapeToSource).not.toHaveBeenCalled();
  });

  it('reads the picked notes as the owner, and skips an archived one', async () => {
    const doc = draft({ ...WRITE, noteIds: ['n1', 'n2'] });
    const store = storeOf(doc);
    const content = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementation(async (container, id, key) => {
      if (container === 'brain_records' && key === 'owner-1') {
        return { id, type: 'note', title: `Note ${id}`, body: `Words of ${id}`, archived: id === 'n2' };
      }
      return content(container, id);
    });
    const ai = { generateJsonResponse: vi.fn(async () => answer()) };
    await runWriteDraftJob(
      { contentId: 'd1' },
      { store, ai, config, now, job: { id: 'j1' }, scrapeToSource: async () => page, env: { BRAIN_ENABLED: 'true', BRAIN_AI_ENABLED: 'true', BRAIN_OWNER_OID: 'owner-1' } }
    );
    const { prompt } = ai.generateJsonResponse.mock.calls[0][0];
    expect(prompt).toContain('Words of n1');
    expect(prompt).not.toContain('Words of n2');
  });

  it('refuses a picked note that holds text an AI wrote, because notes reach the model as the author’s own words', async () => {
    const store = storeOf(draft({ ...WRITE, noteIds: ['n1', 'n2'] }));
    const content = store.readDoc.getMockImplementation();
    let archived = false;
    store.readDoc.mockImplementation(async (container, id, key) => {
      if (container !== 'brain_records') return content(container, id, key);
      const capture = { authorship: 'owner-words', ...(id === 'n2' && { containsAiWritten: true }) };
      return { id, type: 'note', title: `Note ${id}`, body: `Words of ${id}`, archived: archived && id === 'n2', properties: { capture } };
    });
    const env = { BRAIN_ENABLED: 'true', BRAIN_AI_ENABLED: 'true', BRAIN_OWNER_OID: 'owner-1' };
    await expect(readNotes(['n1', 'n2'], { store, env })).rejects.toThrow('text an AI wrote');
    // Archived, it is left out as any archived note is, and the rest are read.
    archived = true;
    expect(await readNotes(['n1', 'n2'], { store, env })).toEqual([{ title: 'Note n1', body: 'Words of n1' }]);
  });
});

describe('improving a draft', () => {
  const mine = `## Start\n\nWhen I was testing [the docs](${LEARN}) in my lab, it broke.`;

  it('suggests, keeps the draft as it was, and leaves the owner’s own link and story alone', async () => {
    const better = answer(article(`When I was testing [the docs](${LEARN}) in my lab, it broke. [Made up](https://example.com/x)`));
    const { stored, ai } = await run(withText(mine, IMPROVE), { answers: [better] });
    expect(stored.postContent).toBe(mine);
    const { body, issues } = stored.draftWriter.suggestion;
    expect(body).toContain(`[the docs](${LEARN})`);
    expect(body).toContain('Made up');
    expect(body).not.toContain('example.com/x');
    expect(issues).toEqual([]);
    expect(ai.generateJsonResponse.mock.calls[0][0].systemPrompt).toContain('Keep them, close to how they were said');
  });

  it('keeps the first version when the second try fails', async () => {
    const short = answer('Too short.');
    const { stored } = await run(withText(mine, IMPROVE), { answers: [short, new Error('model down')] });
    expect(stored.draftWriter.suggestion.issues.length).toBeGreaterThan(0);
  });

  it('refuses an empty draft and one past review, and a second run while one is going', async () => {
    expect((await run(draft(IMPROVE))).error.message).toContain('no text to improve');
    const live = await run(withText(mine, IMPROVE, { Live: true }));
    expect(live.error).toBeTruthy();
    expect(live.store.patchDoc).not.toHaveBeenCalled();
    const going = withText(mine, IMPROVE);
    Object.assign(going.draftWriter, { status: 'running', jobId: 'other', startedAt: NOW.toISOString() });
    expect((await run(going)).error.message).toContain('already working');
  });
});

describe('a run that no longer owns the draft', () => {
  const body = 'My words.';
  /** The job with something else happening to the draft while the model is writing. */
  async function during(change) {
    const store = storeOf(withText(body, { ...IMPROVE, answers: { opinion: SECRET } }));
    const ai = {
      generateJsonResponse: vi.fn(async () => {
        await change(store);
        return answer();
      }),
    };
    const deps = { store, ai, config, env: {}, job: { id: 'j1' }, now };
    const outcome = await runWriteDraftJob({ contentId: 'd1' }, deps).catch((error) => ({ error }));
    return { outcome, stored: store.state.doc };
  }

  it('does not put private words back on a draft that went to review', async () => {
    const { outcome, stored } = await during((store) => store.patchDoc('content', 'd1', { contentStatus: 'in_review', draftWriter: undefined }));
    expect(outcome.error.message).toContain('moved on');
    expect(stored.draftWriter).toBeUndefined();
    expect(JSON.stringify(stored)).not.toContain(SECRET);
  });

  it('does the same when it fails', async () => {
    const { outcome, stored } = await during(async (store) => {
      await store.patchDoc('content', 'd1', { contentStatus: 'in_review', draftWriter: undefined });
      throw new Error('model down');
    });
    expect(outcome.error).toBeTruthy();
    expect(stored.draftWriter).toBeUndefined();
  });

  it('leaves a newer request as it was asked', async () => {
    const newer = { request: IMPROVE, answers: { opinion: 'new' }, status: 'requested', jobId: null };
    const { stored } = await during((store) => store.patchDoc('content', 'd1', { draftWriter: newer }));
    expect(stored.draftWriter).toEqual(newer);
  });

  it('still stores its suggestion when the draft was only saved', async () => {
    const { stored } = await during((store) => store.patchDoc('content', 'd1', { Content: 'Saved.', content: 'Saved.', postContent: 'Saved.' }));
    expect(stored.postContent).toBe('Saved.');
    expect(stored.draftWriter.suggestion.title).toBe('Ten widgets is the limit');
  });
});

it('uses a request once, and forgets its notes, so nobody can run it again', async () => {
  const first = await run(withText('My words.', IMPROVE));
  expect(first.stored.draftWriter.request.noteIds).toEqual([]);
  const again = await run(first.stored);
  expect(again.error.message).toContain('Nothing was asked');
  expect(again.ai.generateJsonResponse).not.toHaveBeenCalled();
});

it('starts when a save lands in the same instant', async () => {
  const store = storeOf(withText('My words.', IMPROVE));
  const real = store.patchDoc.getMockImplementation();
  store.patchDoc.mockImplementationOnce(async () => {
    throw Object.assign(new Error('changed'), { code: 412 });
  });
  store.patchDoc.mockImplementation(real);
  const ai = { generateJsonResponse: vi.fn(async () => answer()) };
  await runWriteDraftJob({ contentId: 'd1' }, { store, ai, config, env: {}, job: { id: 'j1' }, now });
  expect(store.state.doc.draftWriter.status).toBe('complete');
});

describe('finding references', () => {
  const REFS = { mode: 'references', links: ['https://example.com/mine'] };
  const doc = () =>
    withText('Some text.', REFS, {
      Tags: ['azure'],
      deepReview: { claims: [{ source: `${LEARN}/reviewed` }], sources: [{ url: `${LEARN}/unread`, read: false }] },
      draftWriter: { status: 'requested', request: REFS, answers: { happened: SECRET }, source: { url: PAGE, links: [LEARN, 'https://blog.example.com/x'] } },
    });
  const opens = vi.fn(async (url) => ({ response: { ok: !url.includes('mine'), status: 404 }, text: () => '<title>A  page</title>' }));

  it('lists each place once, opens every link, and puts nothing in the article', async () => {
    const { stored, ai } = await run(doc(), { fetchPage: opens });
    expect(stored.draftWriter.references).toEqual([
      { url: 'https://example.com/mine', origin: 'pasted', title: '', works: false, problem: 'The page answered 404.' },
      { url: PAGE, origin: 'source', title: 'A page', works: true, problem: null },
      { url: LEARN, origin: 'in-source', title: 'A page', works: true, problem: null },
      { url: `${LEARN}/reviewed`, origin: 'deep-review', title: 'A page', works: true, problem: null },
    ]);
    expect(stored.postContent).toBe('Some text.');
    // The search is sent the title and tags, and none of the private words or text.
    const sent = JSON.stringify(ai.generateResearchedJsonResponse.mock.calls);
    expect(sent).toContain('New draft');
    for (const words of [SECRET, 'Some text', 'example.com']) expect(sent).not.toContain(words);
  });

  it.each([
    ['AI_OUT_OF_CREDIT', 'no credit left. Add credit at https://platform.claude.com/spending/billing'],
    ['AI_WEB_SEARCH_OFF', 'switched off in the Claude account. Switch it on at https://platform.claude.com/settings/capabilities'],
    [undefined, 'did not answer'],
  ])('still gives the rest of the list when the search fails (%s)', async (code, sentence) => {
    const ai = { generateResearchedJsonResponse: vi.fn(async () => { throw Object.assign(new Error('x'), { code }); }) };
    const { stored } = await run(doc(), { fetchPage: opens, ai });
    expect(stored.draftWriter.references).toHaveLength(4);
    expect(stored.draftWriter.referencesNote).toContain(sentence);
  });
});

it('takes a draft id and nothing else', () => {
  expect(parseWriteDraftPayload({ contentId: ' d1 ', answers: { happened: SECRET } })).toEqual({ value: { contentId: 'd1' } });
  expect(parseWriteDraftPayload({}).error).toBeTruthy();
});
