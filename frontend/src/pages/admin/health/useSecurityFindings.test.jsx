/**
 * The Security findings read. It must not happen until the tab asks, the
 * newest read must win, a failure must leave no stale figures, and "not
 * configured" is an answer rather than an error. The shared read is
 * useServerSummary; this holds it to the Security findings route.
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

import useSecurityFindings, { SECURITY_FINDINGS_ROUTE } from './useSecurityFindings';
import { NOT_DEPLOYED_MESSAGE } from './useServerSummary';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const deferred = () => {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const FIRST = { ok: true, total: 1, fetchedAt: '2026-12-05T10:00:00.000Z' };
const NEWER = { ok: true, total: 2, fetchedAt: '2026-12-05T10:05:00.000Z' };
const NOT_CONFIGURED = {
  ok: false,
  code: 'INTEGRATION_NOT_CONFIGURED',
  error: 'Aikido is not configured',
  dashboardUrl: 'https://app.aikido.dev/',
};

beforeEach(() => {
  getJSON.mockReset();
});

describe('useSecurityFindings', () => {
  it('reads nothing until enabled, and is not loading meanwhile', () => {
    const { result } = renderHook(() => useSecurityFindings(false));
    expect(getJSON).not.toHaveBeenCalled();
    expect(result.current.requested).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('reads its own route once when enabled, and keeps the answer when disabled again', async () => {
    getJSON.mockResolvedValue(FIRST);
    const { result, rerender } = renderHook(({ on }) => useSecurityFindings(on), {
      initialProps: { on: false },
    });
    rerender({ on: true });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toEqual(FIRST));
    expect(SECURITY_FINDINGS_ROUTE).toBe('cms/security-findings');
    expect(getJSON).toHaveBeenCalledWith(SECURITY_FINDINGS_ROUTE);

    rerender({ on: false });
    rerender({ on: true });
    expect(getJSON).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual(FIRST);
  });

  it('still loads under StrictMode', async () => {
    getJSON.mockResolvedValue(FIRST);
    const { result } = renderHook(() => useSecurityFindings(true), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.data).toEqual(FIRST));
  });

  it('does not let a slow first read overwrite a refresh that resolved before it', async () => {
    const slow = deferred();
    getJSON.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(NEWER);
    const { result } = renderHook(() => useSecurityFindings(true));

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(NEWER);

    await act(async () => {
      slow.resolve(FIRST);
      await slow.promise;
    });
    expect(result.current.data).toEqual(NEWER);
  });

  it('clears the summary and sets the error when a refresh is refused (429)', async () => {
    const refused = Object.assign(new Error('Aikido is busy; try again in 30 seconds.'), {
      status: 429,
    });
    getJSON.mockResolvedValueOnce(FIRST).mockRejectedValueOnce(refused);
    const { result } = renderHook(() => useSecurityFindings(true));
    await waitFor(() => expect(result.current.data).toEqual(FIRST));

    let landed;
    await act(async () => {
      landed = await result.current.refresh();
    });
    expect(landed).toBe(false);
    expect(result.current.error).toBe('Aikido is busy; try again in 30 seconds.');
    expect(result.current.data).toBeNull();
  });

  it('says the server is not deployed yet when the route answers 404', async () => {
    getJSON.mockRejectedValue(
      Object.assign(new Error('cms/security-findings failed with HTTP 404.'), { status: 404 })
    );
    const { result } = renderHook(() => useSecurityFindings(true));
    await waitFor(() => expect(result.current.error).toBe(NOT_DEPLOYED_MESSAGE));
    expect(result.current.data).toBeNull();
  });

  it('passes "not configured" through as a state, not an error', async () => {
    getJSON.mockResolvedValue(NOT_CONFIGURED);
    const { result } = renderHook(() => useSecurityFindings(true));
    await waitFor(() => expect(result.current.notConfigured).toEqual(NOT_CONFIGURED));
    expect(result.current.error).toBe('');
    expect(result.current.data).toBeNull();
  });

  it('treats any other ok:false body as an error, with a fallback sentence', async () => {
    getJSON.mockResolvedValue({ ok: false, status: 502 });
    const { result } = renderHook(() => useSecurityFindings(true));
    await waitFor(() =>
      expect(result.current.error).toBe('The security findings summary could not be read.')
    );
    expect(result.current.notConfigured).toBeNull();
  });
});
