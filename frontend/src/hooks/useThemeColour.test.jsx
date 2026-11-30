import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { tokenColour, useThemeColour } from './useThemeColour';

const root = document.documentElement;

afterEach(() => {
  root.style.removeProperty('--example-ink');
  root.classList.remove('dark');
  root.removeAttribute('data-admin');
});

describe('tokenColour', () => {
  it('writes a token as a colour the chart library can read, with its opacity', () => {
    expect(tokenColour('240 10% 4%')).toBe('hsla(240, 10%, 4%, 1)');
    expect(tokenColour('  0 0% 98% ', 0.15)).toBe('hsla(0, 0%, 98%, 0.15)');
    expect(tokenColour('0 62.8% 30.6%', 0.5)).toBe('hsla(0, 62.8%, 30.6%, 0.5)');
  });

  it('gives nothing for a token that is not set or is not three numbers', () => {
    for (const value of ['', undefined, null, 'red', '#18181b', '240 10%', 'var(--other)']) {
      expect(tokenColour(value), String(value)).toBeUndefined();
    }
  });
});

describe('useThemeColour', () => {
  it('reads the token from the page', () => {
    root.style.setProperty('--example-ink', '240 10% 4%');
    const { result } = renderHook(() => useThemeColour('--example-ink'));
    expect(result.current(1)).toBe('hsla(240, 10%, 4%, 1)');
    expect(result.current(0.2)).toBe('hsla(240, 10%, 4%, 0.2)');
  });

  it('gives nothing while the token is not set, so a chart keeps its default', () => {
    const { result } = renderHook(() => useThemeColour('--example-ink'));
    expect(result.current(1)).toBeUndefined();
  });

  it('reads the token again when the theme changes', async () => {
    root.style.setProperty('--example-ink', '240 10% 4%');
    const { result } = renderHook(() => useThemeColour('--example-ink'));
    expect(result.current(1)).toBe('hsla(240, 10%, 4%, 1)');

    // What the theme switch does: a new value, and the `dark` class.
    act(() => {
      root.style.setProperty('--example-ink', '0 0% 98%');
      root.classList.add('dark');
    });
    await waitFor(() => expect(result.current(1)).toBe('hsla(0, 0%, 98%, 1)'));
  });

  it('reads it again when the admin shell marks the page, after this was drawn', async () => {
    const { result } = renderHook(() => useThemeColour('--example-ink'));
    expect(result.current(1)).toBeUndefined();
    act(() => {
      root.style.setProperty('--example-ink', '240 6% 10%');
      root.setAttribute('data-admin', '');
    });
    await waitFor(() => expect(result.current(1)).toBe('hsla(240, 6%, 10%, 1)'));
  });
});
