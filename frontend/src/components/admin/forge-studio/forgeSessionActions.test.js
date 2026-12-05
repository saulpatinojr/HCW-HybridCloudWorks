/**
 * followAddress and the reads behind it (#2064), over a plain `ctx` that
 * runs the real reducer: which read may change the session, when an open is
 * held back, and when the session writes its id into the URL.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { followAddress, loadDoc } from './forgeSessionActions';
import { forgeSessionReducer, hasUnsavedWork, initialState } from './forgeSessionReducer';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args), postJSON: vi.fn() }));
vi.mock('@/lib/jobs', () => ({ runJob: vi.fn() }));

const doc = (id, Title) => ({ id, Title, Summary: '', content: `${Title} body`, _etag: 'e' });

/** A session as the hook wires it, with the URL held in `address`. */
function makeCtx(address = '', state = initialState(address)) {
  const ctx = {
    state,
    written: [],
    reads: { latest: 0 },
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

  it('a Reload of the same document keeps a brief change counted; a saved brief clears it', () => {
    const shown = forgeSessionReducer(started, { type: 'showDoc', doc: doc('c1', 'T') });
    const changed = forgeSessionReducer(shown, { type: 'setBrief', field: 'tone', value: 'Calm' });
    const reloaded = forgeSessionReducer(changed, { type: 'showDoc', doc: doc('c1', 'T') });
    expect(hasUnsavedWork(reloaded)).toBe(true);
    const saved = forgeSessionReducer(reloaded, {
      type: 'briefSaved',
      title: reloaded.title,
      brief: reloaded.brief,
    });
    expect(hasUnsavedWork(saved)).toBe(false);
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
