/**
 * followAddress and the reads behind it (#2064), over a plain `ctx` that
 * runs the real reducer: which read may change the session, when an open is
 * held back, and when the session writes its id into the URL.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  followAddress,
  generate,
  loadDoc,
  save,
  saveAsDraft,
  sendToReview,
  start,
} from './forgeSessionActions';
import { forgeSessionReducer, hasUnsavedWork, initialState } from './forgeSessionReducer';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/lib/jobs', () => ({ runJob: vi.fn() }));

const doc = (id, Title) => ({ id, Title, Summary: '', content: `${Title} body`, _etag: 'e' });

/**
 * A session as the hook wires it, with the URL held in `address`. Like the
 * hook, it starts on no document: the URL's document is opened by
 * followAddress.
 */
function makeCtx(address = '', state = initialState()) {
  const ctx = {
    state,
    written: [],
    reads: { latest: 0, session: 0 },
    dispatch: (action) => {
      ctx.state = forgeSessionReducer(ctx.state, action);
    },
    get: () => ctx.state,
    address: () => ctx.addressNow,
    onContentId: (id) => {
      ctx.written.push(id);
      ctx.addressNow = id;
    },
  };
  ctx.addressNow = address;
  return ctx;
}

/** Answers reads one by one, in the order the test chooses. */
function deferredReads() {
  const pending = [];
  getJSON.mockImplementation(
    (route) =>
      new Promise((resolve) => {
        pending.push({ id: decodeURIComponent(route.split('=')[1]), resolve });
      })
  );
  return {
    pending,
    answer: async (index, item) => {
      pending[index].resolve({ success: true, item });
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
});

describe('hasUnsavedWork', () => {
  const started = forgeSessionReducer(initialState(), {
    type: 'start',
    mode: 'idea',
    title: 'Seeded',
    briefExtras: {},
  });

  it('a start as it was seeded is not unsaved work', () => {
    expect(hasUnsavedWork(initialState())).toBe(false);
    expect(hasUnsavedWork(started)).toBe(false);
  });

  it.each([
    ['kind', 'guide'],
    ['ideaOrigin', 'repurposing'],
    ['targetChannel', 'framework'],
    ['templateKey', 'how_to'],
    ['objective', 'Teach it'],
  ])('a changed %s is unsaved work, measured against the seed', (field, value) => {
    const changed = forgeSessionReducer(started, { type: 'setBrief', field, value });
    expect(hasUnsavedWork(changed)).toBe(true);
    const back = forgeSessionReducer(changed, {
      type: 'setBrief',
      field,
      value: started.brief[field],
    });
    expect(hasUnsavedWork(back)).toBe(false);
  });

  it('a changed title, and an edited text of a loaded document, are unsaved work', () => {
    expect(hasUnsavedWork(forgeSessionReducer(started, { type: 'setTitle', title: 'X' }))).toBe(
      true
    );
    const shown = forgeSessionReducer(started, { type: 'showDoc', doc: doc('c1', 'T') });
    expect(hasUnsavedWork(shown)).toBe(false);
    for (const field of ['title', 'summary', 'body']) {
      const edited = forgeSessionReducer(shown, { type: 'setText', field, value: 'edited' });
      expect(hasUnsavedWork(edited)).toBe(true);
    }
  });

  it('with a document open, a changed brief or title field does not hold (Save cannot keep it)', () => {
    const shown = forgeSessionReducer(started, { type: 'showDoc', doc: doc('c1', 'T') });
    const changed = forgeSessionReducer(shown, { type: 'setBrief', field: 'tone', value: 'Calm' });
    expect(hasUnsavedWork(changed)).toBe(false);
    expect(hasUnsavedWork(forgeSessionReducer(changed, { type: 'setTitle', title: 'X' }))).toBe(
      false
    );
  });
});

describe('followAddress (#2064)', () => {
  it('an older read of the same document cannot overwrite a newer one', async () => {
    const reads = deferredReads();
    const ctx = makeCtx('c1');
    followAddress(ctx, 'c1'); // read 0, for c1
    ctx.addressNow = 'c2';
    followAddress(ctx, 'c2'); // read 1, for c2
    ctx.addressNow = 'c1';
    followAddress(ctx, 'c1'); // read 2, for c1 again
    expect(reads.pending.map((read) => read.id)).toEqual(['c1', 'c2', 'c1']);

    await reads.answer(2, doc('c1', 'Newer'));
    expect(ctx.state.text.title).toBe('Newer');
    await reads.answer(0, doc('c1', 'Older'));
    await reads.answer(1, doc('c2', 'Other'));
    expect(ctx.state.text.title).toBe('Newer');
    expect(ctx.written).toEqual([]); // the URL already named it; nothing written back
  });

  it('holds while an operation is under way, and opens once it has finished', async () => {
    getJSON.mockResolvedValue({ success: true, item: doc('c2', 'Second') });
    const ctx = makeCtx('c2');
    ctx.dispatch({ type: 'begin', busy: 'generate' });
    followAddress(ctx, 'c2');
    expect(ctx.state.opening).toEqual({ id: 'c2', status: 'held', reason: 'busy' });
    expect(getJSON).not.toHaveBeenCalled();

    ctx.dispatch({ type: 'end' });
    await followAddress(ctx, 'c2');
    expect(ctx.state.doc.id).toBe('c2');
    expect(ctx.state.opening).toBeNull();
  });

  it('a read the session makes itself does not write over a URL the owner moved on', async () => {
    getJSON.mockResolvedValue({ success: true, item: doc('c1', 'First') });
    const ctx = makeCtx('', { ...initialState(), contentId: 'c1' });
    ctx.addressNow = 'c2'; // the owner opened another document meanwhile
    await loadDoc(ctx, 'c1');
    expect(ctx.written).toEqual([]);

    const fresh = makeCtx('');
    await loadDoc(fresh, 'c1'); // a new draft's first read: the URL named nothing
    expect(fresh.written).toEqual(['c1']);
  });
});

describe('a bookmarked document held back while the owner types (#2064)', () => {
  it('leaves the session on no document, so Save as a draft makes a new one', async () => {
    const reads = deferredReads();
    const ctx = makeCtx('c1');
    const opened = followAddress(ctx, 'c1');
    ctx.dispatch({ type: 'setTitle', title: 'My own title' });
    ctx.dispatch({ type: 'setBrief', field: 'objective', value: 'My own objective' });
    await reads.answer(0, doc('c1', 'Bookmarked'));
    await opened;
    expect(ctx.state.opening).toMatchObject({ id: 'c1', status: 'held', reason: 'unsaved' });
    expect(ctx.state.doc).toBeNull();
    expect(ctx.state.contentId).toBe('');

    postJSON.mockImplementation(async (route) =>
      route === 'cms/drafts' ? { ok: true, draft: { id: 'n1' } } : { ok: true, success: true }
    );
    getJSON.mockReset();
    getJSON.mockResolvedValue({ success: true, item: doc('n1', 'My own title') });
    await saveAsDraft(ctx);
    const routes = postJSON.mock.calls.map(([route, body]) => [route, body?.contentId]);
    expect(routes[0]).toEqual(['cms/drafts', undefined]);
    expect(routes).not.toContainEqual(['cms/forge/brief', 'c1']);
  });
});

describe('an operation that finishes after the owner started again (#2064)', () => {
  it('changes nothing in the new session and writes nothing into the URL', async () => {
    let answerDraft;
    postJSON.mockImplementation((route) =>
      route === 'cms/drafts'
        ? new Promise((resolve) => {
            answerDraft = () => resolve({ ok: true, draft: { id: 'old' } });
          })
        : Promise.resolve({ ok: true, success: true })
    );
    getJSON.mockResolvedValue({ success: true, item: doc('old', 'Old draft') });
    const ctx = makeCtx('');
    ctx.dispatch({ type: 'setTitle', title: 'Old title' });
    const saving = saveAsDraft(ctx);
    await vi.waitFor(() => expect(answerDraft).toBeTypeOf('function'));
    start(ctx, 'manual', { title: 'Fresh start' });
    answerDraft();
    await saving;
    expect(ctx.state.doc).toBeNull();
    expect(ctx.state.contentId).toBe('');
    expect(ctx.state.title).toBe('Fresh start');
    expect(ctx.state.notice).toBeNull();
    expect(ctx.written).toEqual(['']);
    expect(hasUnsavedWork(ctx.state)).toBe(false);
  });
});

describe('typing while a save is out (#2064)', () => {
  it('keeps what was typed after the save was sent as unsaved', async () => {
    let answerSave;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerSave = () => resolve({ ok: true, etag: 'e2' });
        })
    );
    const ctx = makeCtx('', initialState());
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    ctx.dispatch({ type: 'setText', field: 'body', value: 'sent body' });
    const saving = save(ctx);
    await vi.waitFor(() => expect(answerSave).toBeTypeOf('function'));
    ctx.dispatch({ type: 'setText', field: 'body', value: 'typed while saving' });
    answerSave();
    expect(await saving).toBe(true);
    expect(ctx.state.doc.content).toBe('sent body');
    expect(ctx.state.text.body).toBe('typed while saving');
    expect(hasUnsavedWork(ctx.state)).toBe(true);
  });
});

describe('moving from an open document to one that cannot be read (#2064)', () => {
  it('clears the open document, so nothing is saved onto it under the new address', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    const ctx = makeCtx('c2');
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    await followAddress(ctx, 'c2');
    expect(ctx.state.doc).toBeNull();
    expect(ctx.state.contentId).toBe('');
    expect(ctx.state.error).toBe('Not found');
    expect(ctx.state.opening).toMatchObject({ id: 'c2', status: 'failed' });
    expect(followAddress(ctx, 'c2')).toBeNull();
  });

  it('keeps an open document that has unsaved edits', async () => {
    let fail;
    getJSON.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error('Not found'));
        })
    );
    const ctx = makeCtx('c2');
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    const opening = followAddress(ctx, 'c2');
    ctx.dispatch({ type: 'setText', field: 'body', value: 'typed meanwhile' });
    fail();
    await opening;
    expect(ctx.state.doc?.id).toBe('c1');
    expect(ctx.state.text.body).toBe('typed meanwhile');
    expect(ctx.state.opening).toMatchObject({ id: 'c2', status: 'failed' });
  });
});

describe('a read that is still out (#2064)', () => {
  it('a Reload that comes back after the owner typed keeps what they typed', async () => {
    const reads = deferredReads();
    const ctx = makeCtx('c1');
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    const reloading = loadDoc(ctx, 'c1');
    ctx.dispatch({ type: 'setText', field: 'body', value: 'typed during the read' });
    await reads.answer(0, { ...doc('c1', 'First'), content: 'server body' });
    await reloading;
    expect(ctx.state.text.body).toBe('typed during the read');
    expect(ctx.state.notice).toMatch(/your changes were kept/);
    expect(ctx.state.loading).toBe(false);
  });

  it('no action starts on the open document while the URL names another', async () => {
    deferredReads();
    const ctx = makeCtx('c2');
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    followAddress(ctx, 'c2');
    expect(ctx.state.loading).toBe(true);
    expect(await generate(ctx)).toBeNull();
    expect(await save(ctx)).toBe(false);
    expect(postJSON).not.toHaveBeenCalled();
    expect(ctx.state.error).toMatch(/being read/);
  });
});

describe('typing while an operation is out (#2064)', () => {
  it('keeps what was typed before the operation read the document again', async () => {
    let answerSend;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerSend = () => resolve({ ok: true });
        })
    );
    getJSON.mockResolvedValue({ success: true, item: { ...doc('c1', 'First'), stage: 'review' } });
    const ctx = makeCtx('c1');
    ctx.dispatch({ type: 'showDoc', doc: doc('c1', 'First') });
    const sending = sendToReview(ctx);
    await vi.waitFor(() => expect(answerSend).toBeTypeOf('function'));
    ctx.dispatch({ type: 'setText', field: 'body', value: 'typed while sending' });
    answerSend();
    await sending;
    expect(ctx.state.text.body).toBe('typed while sending');
    expect(hasUnsavedWork(ctx.state)).toBe(true);
  });
});
