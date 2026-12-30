/** The way back after a sign-in that leaves the site: once, for ten minutes, and to Admin only. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberReturn, takeReturn } from './signInReturn';

const SETUP = '/admin/integrations?tab=setup';

describe('the way back after a sign-in', () => {
  beforeEach(() => sessionStorage.clear());

  it('gives the address back once', () => {
    rememberReturn(SETUP);
    expect(takeReturn()).toBe(SETUP);
    expect(takeReturn()).toBeNull();
  });

  it('forgets it after ten minutes, and after one look', () => {
    rememberReturn(SETUP, 0);
    expect(takeReturn(10 * 60 * 1000 + 1)).toBeNull();
    expect(takeReturn(1)).toBeNull();
  });

  it.each([
    'https://example.com/admin',
    '//example.com/admin',
    '/administrator',
    '/about',
    '',
    null,
    42,
  ])('never goes to %s', (path) => {
    rememberReturn(path);
    expect(takeReturn()).toBeNull();
  });

  it('answers nothing when the browser keeps nothing', () => {
    sessionStorage.setItem('hcw.signInReturn', 'not json');
    expect(takeReturn()).toBeNull();
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => rememberReturn(SETUP)).not.toThrow();
    refuse.mockRestore();
  });
});
