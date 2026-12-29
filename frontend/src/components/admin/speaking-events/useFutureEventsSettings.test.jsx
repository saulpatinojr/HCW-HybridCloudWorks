/** The owner's Events to apply to choices: kept on the server, with this browser's copy behind it. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { FUTURE_EVENTS_DEFAULTS } from '@/lib/futureEventsSettings';
import { cleanFutureEvents } from '../../../../../functions/src/lib/admin-integrations/future-events-settings.js';
import useFutureEventsSettings, {
  KEPT_IN_BROWSER,
  SETTINGS_STORAGE,
} from './useFutureEventsSettings';

const getSettings = vi.fn();
const saveSettings = vi.fn();
vi.mock('@/lib/adminSettings', () => ({
  readIntegrationSettings: (...args) => getSettings(...args),
  saveIntegrationSettings: (...args) => saveSettings(...args),
}));

const browserCopy = () => JSON.parse(localStorage.getItem(SETTINGS_STORAGE));
const open = () => renderHook(() => useFutureEventsSettings(true));

beforeEach(() => {
  localStorage.clear();
  getSettings.mockReset().mockResolvedValue({});
  saveSettings.mockReset().mockResolvedValue({});
});

describe('useFutureEventsSettings', () => {
  it('starts on the defaults, then on what the server holds', async () => {
    getSettings.mockResolvedValue({ futureEvents: { view: 'open', daysKept: 60 } });
    const { result } = open();
    expect(result.current.values).toEqual(FUTURE_EVENTS_DEFAULTS);
    await waitFor(() => expect(result.current.values.view).toBe('open'));
    expect(result.current.values).toMatchObject({ daysKept: 60, warnDays: 7 });
    // The next visit opens on it at once.
    expect(browserCopy()).toEqual({ view: 'open', daysKept: 60, unsent: {} });
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('saves a choice at once, sending only that setting', async () => {
    const { result } = open();
    await act(() => result.current.set('view', 'applied'));
    expect(result.current.values.view).toBe('applied');
    expect(saveSettings).toHaveBeenCalledExactlyOnceWith({ futureEvents: { view: 'applied' } });
    expect(result.current).toMatchObject({ saving: false, problem: '' });
  });

  it('does not let a slow read undo a choice', async () => {
    let answer;
    getSettings.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = open();
    await act(() => result.current.set('view', 'declined'));
    await act(async () => answer({ futureEvents: { view: 'all', match: 80 } }));
    expect(result.current.values).toMatchObject({ view: 'declined', match: 80 });
  });

  it('sends the last of several quick choices last, never two saves at a time', async () => {
    let finish;
    saveSettings.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { result } = open();
    act(() => {
      result.current.set('view', 'open');
      result.current.set('view', '');
      result.current.set('view', 'interested');
    });
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(result.current.saving).toBe(true);
    await act(async () => finish({}));
    expect(saveSettings.mock.calls.map(([sent]) => sent.futureEvents.view)).toEqual([
      'open',
      'interested',
    ]);
  });

  it('keeps a choice the older live server refuses, and stores it by itself after the deploy', async () => {
    saveSettings.mockRejectedValue(
      Object.assign(new Error('Unknown field(s): futureEvents'), { status: 400 })
    );
    const first = open();
    await act(() => first.result.current.set('view', 'open'));
    expect(first.result.current.problem).toBe(KEPT_IN_BROWSER);
    first.unmount();

    saveSettings.mockReset().mockResolvedValue({});
    getSettings.mockResolvedValue({ futureEvents: { view: 'all' } });
    const second = open();
    expect(second.result.current.values.view).toBe('open');
    await waitFor(() => expect(browserCopy().unsent).toEqual({}));
    expect(saveSettings).toHaveBeenCalledExactlyOnceWith({ futureEvents: { view: 'open' } });
    expect(second.result.current).toMatchObject({ values: { view: 'open' }, problem: '' });
  });

  it('knows an older server that has the settings but not the newest of them', async () => {
    const { error } = cleanFutureEvents({ newest: 1 });
    saveSettings.mockRejectedValue(Object.assign(new Error(error), { status: 400 }));
    const { result } = open();
    await act(() => result.current.set('sort', 'close'));
    expect(result.current.problem).toBe(KEPT_IN_BROWSER);
  });

  it('sends a failed choice again with the next one, so neither is lost', async () => {
    const { result } = open();
    await waitFor(() => expect(result.current.read.loaded).toBe(true));
    saveSettings.mockRejectedValueOnce(new Error('No connection.'));
    await act(() => result.current.set('daysKept', 90));
    expect(result.current.problem).toMatch(/not saved yet/);
    await act(() => result.current.set('view', 'open'));
    expect(saveSettings).toHaveBeenLastCalledWith({ futureEvents: { daysKept: 90, view: 'open' } });
    expect(result.current.problem).toBe('');
  });

  it('says when the saved settings could not be read, and tries again', async () => {
    getSettings.mockRejectedValueOnce(new Error('Down.'));
    const { result } = open();
    await waitFor(() => expect(result.current.problem).toMatch(/could not be read: Down\./));
    expect(result.current.read.loaded).toBe(false);
    getSettings.mockResolvedValue({ futureEvents: { daysKept: 0 } });
    await act(() => result.current.retry());
    expect(result.current).toMatchObject({ problem: '', values: { daysKept: 0 } });
  });

  it('says so when a save fails for another reason, and Try again sends it', async () => {
    const { result } = open();
    await waitFor(() => expect(result.current.read.loaded).toBe(true));
    saveSettings.mockRejectedValueOnce(new Error('No connection.'));
    await act(() => result.current.set('match', 0));
    expect(result.current.problem).toMatch(/not saved yet: No connection\./);
    await act(() => result.current.retry());
    expect(saveSettings).toHaveBeenCalledTimes(2);
    expect(result.current.problem).toBe('');
  });
});
