/**
 * "Import .ics" on the Sources tab (#2162): sends the file's text once, reads
 * the stored talks again, and says plainly when the live server does not have
 * the route yet. Placeholder data only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import useIcsImport, { IMPORT_NOT_DEPLOYED, ICS_MAX_BYTES } from './useIcsImport';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({ postJSON: (...args) => postJSON(...args) }));

const stored = { refresh: vi.fn() };
const ICS =
  'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:example@example.com\r\nSUMMARY:Example Conference\r\nEND:VEVENT\r\nEND:VCALENDAR';
const fileOf = (text, size = text.length) => ({ size, text: vi.fn(async () => text) });

beforeEach(() => {
  postJSON
    .mockReset()
    .mockResolvedValue({ success: true, created: 1, updated: 0, skipped: 0, problems: [] });
  stored.refresh.mockReset().mockResolvedValue(true);
});

describe('useIcsImport', () => {
  it('sends the text, keeps the answer and reads the stored talks again', async () => {
    const { result } = renderHook(() => useIcsImport(stored));
    await act(() => result.current.importFile(fileOf(ICS)));
    expect(postJSON).toHaveBeenCalledWith('importSpeakerEventsIcs', { ics: ICS });
    expect(stored.refresh).toHaveBeenCalledTimes(1);
    expect(result.current.result).toMatchObject({ created: 1 });
    expect(result.current.importing).toBe(false);
  });

  it('a second choice while the first is in flight sends nothing', async () => {
    let release;
    postJSON.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const { result } = renderHook(() => useIcsImport(stored));
    let first;
    act(() => {
      first = result.current.importFile(fileOf(ICS));
    });
    await act(() => result.current.importFile(fileOf(ICS)));
    await act(async () => {
      release({ success: true, created: 1 });
      await first;
    });
    expect(postJSON).toHaveBeenCalledTimes(1);
  });

  it('says the import is not deployed yet when the server answers 404', async () => {
    postJSON.mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    const { result } = renderHook(() => useIcsImport(stored));
    await act(() => result.current.importFile(fileOf(ICS)));
    expect(result.current.error).toBe(IMPORT_NOT_DEPLOYED);
    expect(stored.refresh).not.toHaveBeenCalled();
  });

  it('refuses a file over the limit without sending it', async () => {
    const { result } = renderHook(() => useIcsImport(stored));
    await act(() => result.current.importFile(fileOf(ICS, ICS_MAX_BYTES + 1)));
    expect(postJSON).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/larger than 1 MB/);
  });
});
