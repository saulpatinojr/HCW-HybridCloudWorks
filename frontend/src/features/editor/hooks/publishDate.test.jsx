/**
 * The publish date in the Editor. The box used to show today for every
 * article, because the date arrives as text and only a Date object was read,
 * and a save wrote that day over the real one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const getJSON = vi.fn();
const postJSON = vi.fn();

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/lib/auditLog', () => ({ logAdminAction: vi.fn() }));
vi.mock('@/hooks/usePublicData', () => ({ usePublicData: () => ({ data: null, loading: false }) }));

const { useEditorState } = await import('./useEditorState.js');
const { fieldsFromDoc, publishDateHint, publishDateToSave } = await import('./editorDocModel.js');

const STORED = '2025-06-02T15:04:05.000Z';

async function openEditor(over) {
  getJSON.mockResolvedValue({
    item: { id: 'c1', Title: 'Made-up title', blogDraft: 'x', ...over },
  });
  const view = renderHook(() => useEditorState('c1', vi.fn()));
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view;
}

async function savedDate(view) {
  await act(async () => {
    await view.result.current.handleSave();
  });
  const [, body] = postJSON.mock.calls.find(([name]) => name === 'saveEditorDraft');
  return body.publishedDate;
}

beforeEach(() => {
  vi.clearAllMocks();
  postJSON.mockResolvedValue({ success: true, blogEditedAt: '2026-06-01T12:00:00.000Z' });
});

describe('the date the Editor opens with', () => {
  it.each([
    ['text', { publishedDate: STORED }],
    ['a day without a time', { publishedDate: '2025-06-02' }],
    ['a Date', { publishedDate: new Date(STORED) }],
    ['an old timestamp', { publishedDate: { seconds: Date.parse(STORED) / 1000 } }],
    ['an older field name', { 'Published At': STORED }],
  ])('is the one the article has, stored as %s', (_, data) => {
    expect(fieldsFromDoc(data).publishedDate).toBe('2025-06-02');
  });

  it('is empty, not today, when the article has none or one that cannot be read', () => {
    expect(fieldsFromDoc({ Title: 'Made-up title' }).publishedDate).toBe('');
    expect(fieldsFromDoc({ publishedDate: 'soon' }).publishedDate).toBe('');
  });
});

describe('the date a save writes', () => {
  it('is the stored one, to the second, when nobody changed it', async () => {
    expect(await savedDate(await openEditor({ publishedDate: STORED }))).toBe(STORED);
  });

  it('is the day picked in the box', async () => {
    const view = await openEditor({ publishedDate: STORED });
    act(() => view.result.current.setField('publishedDate', '2026-01-15'));
    expect(await savedDate(view)).toBe('2026-01-15T12:00:00.000Z');
  });

  it('stays empty for an article that has no date', async () => {
    expect(await savedDate(await openEditor({}))).toBe('');
  });

  it('is empty once the box is cleared', async () => {
    const view = await openEditor({ publishedDate: STORED });
    act(() => view.result.current.setField('publishedDate', ''));
    expect(await savedDate(view)).toBe('');
  });

  it('reads as the same day in Honolulu, Chicago and Tokyo', () => {
    const sent = new Date(publishDateToSave({}, '2026-01-15'));
    for (const timeZone of ['Pacific/Honolulu', 'America/Chicago', 'Asia/Tokyo']) {
      expect(sent.toLocaleDateString('en-US', { timeZone })).toBe('1/15/2026');
    }
  });

  it('turns a stored midnight, which is a day without a time, into noon', () => {
    const blog = { publishedDate: '2025-06-02T00:00:00.000Z' };
    expect(publishDateToSave(blog, '2025-06-02')).toBe('2025-06-02T12:00:00.000Z');
  });
});

describe('the line under the date box', () => {
  it('says how to change the date of a live article', () => {
    expect(publishDateHint({ Live: true }, '2025-06-02')).toMatch(/Change it any time/);
  });

  it('says that a draft keeps the date in the box', () => {
    expect(publishDateHint({}, '2025-06-02')).toMatch(/even if it goes live on another day/);
  });

  it('says that an article with no date gets the day it goes live', () => {
    expect(publishDateHint({}, '')).toMatch(/the day it goes live/);
    expect(publishDateHint(null, '')).toMatch(/the day it goes live/);
  });

  it('names the date an article falls back to when the box is empty', () => {
    expect(publishDateHint({ 'Published At': STORED }, '')).toMatch(/keeps 2025-06-02/);
  });
});
