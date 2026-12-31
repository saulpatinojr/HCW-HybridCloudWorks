import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { postJSON } from '@/lib/api';
import { noteWrite } from '@/lib/writeEvents';
import useOutlookNudge, { NUDGE_AFTER_MS } from './useOutlookNudge';

vi.mock('@/lib/api', () => ({ postJSON: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  postJSON.mockRejectedValue(new Error('an older server'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

const after = (...routes) => {
  routes.forEach(noteWrite);
  vi.advanceTimersByTime(NUDGE_AFTER_MS);
  return postJSON.mock.calls.length;
};

describe('useOutlookNudge', () => {
  it('asks once for several saves in a row, and stays quiet when it fails', () => {
    renderHook(() => useOutlookNudge('super_admin'));
    expect(after('upsertSpeakerEvent', 'cms/cert-plans/abc', 'cms/cert-tracker/abc')).toBe(1);
    expect(postJSON).toHaveBeenCalledWith('cms/outlook-calendar/sync', {});
  });

  it('leaves saves that move no date alone', () => {
    renderHook(() => useOutlookNudge('super_admin'));
    expect(after('cms/community-days/refresh', 'cms/outlook-calendar/sync', 'linkieProxy')).toBe(0);
  });

  it.each(['editor', null, undefined])('does nothing for the role %s', (role) => {
    renderHook(() => useOutlookNudge(role));
    expect(after('upsertSpeakerEvent')).toBe(0);
  });

  it('stops when the portal is closed', () => {
    const { unmount } = renderHook(() => useOutlookNudge('super_admin'));
    noteWrite('upsertSpeakerEvent');
    unmount();
    expect(after('upsertSpeakerEvent')).toBe(0);
  });
});
