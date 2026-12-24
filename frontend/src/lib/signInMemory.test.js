import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetSignedIn,
  isSignedInHere,
  noteOwnSignInTried,
  onSignedOutInAnotherTab,
  ownSignInWasTried,
  rememberSignedIn,
  watchSignedInHere,
} from '@/lib/signInMemory';

const clear = () => {
  window.localStorage.clear();
  window.sessionStorage.clear();
};
beforeEach(clear);
afterEach(() => {
  vi.restoreAllMocks();
  clear();
});

describe('what the browser remembers about the admin sign-in', () => {
  it('knows nobody until someone has signed in here', () => {
    expect(isSignedInHere()).toBe(false);
    rememberSignedIn();
    expect(isSignedInHere()).toBe(true);
  });

  it('allows one try a tab, and a fresh one after the next real sign-in', () => {
    expect(ownSignInWasTried()).toBe(false);
    noteOwnSignInTried();
    expect(ownSignInWasTried()).toBe(true);
    rememberSignedIn();
    expect(ownSignInWasTried()).toBe(false);
  });

  it('forgets after a sign-out on purpose', () => {
    rememberSignedIn();
    forgetSignedIn();
    expect(isSignedInHere()).toBe(false);
  });

  it('tells a watcher of every change in this tab, until it stops watching', () => {
    const heard = vi.fn();
    const stop = watchSignedInHere(heard);
    rememberSignedIn();
    forgetSignedIn();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    rememberSignedIn();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('keeps one fixed word and nothing about the person', () => {
    rememberSignedIn();
    expect({ ...window.localStorage }).toEqual({ 'hcw.admin.signed-in-on-this-browser': '1' });
  });

  it('shows the card, and throws nothing, where the browser refuses storage', () => {
    rememberSignedIn();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(isSignedInHere()).toBe(false);
    expect(ownSignInWasTried()).toBe(true);
    expect(() => rememberSignedIn()).not.toThrow();
    expect(() => noteOwnSignInTried()).not.toThrow();
  });

  it('hears a sign-out in another tab, and only that', () => {
    const NOTE = 'hcw.admin.signed-in-on-this-browser';
    const heard = vi.fn();
    const stop = onSignedOutInAnotherTab(heard);
    const tell = (init, storageArea = window.localStorage) =>
      window.dispatchEvent(new StorageEvent('storage', { ...init, storageArea }));

    tell({ key: 'something-else', newValue: null });
    tell({ key: NOTE, newValue: '1' });
    // The tab's own storage being cleared, by a frame of the same site.
    tell({ key: null, newValue: null }, window.sessionStorage);
    expect(heard).not.toHaveBeenCalled();

    tell({ key: NOTE, newValue: null });
    tell({ key: null, newValue: null });
    expect(heard).toHaveBeenCalledTimes(2);

    // An old sign-out heard late, after someone signed in again.
    rememberSignedIn();
    tell({ key: NOTE, newValue: null });
    expect(heard).toHaveBeenCalledTimes(2);
    forgetSignedIn();

    stop();
    tell({ key: NOTE, newValue: null });
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
