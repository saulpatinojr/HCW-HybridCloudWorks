/**
 * An article the owner took down can still have a copy in the older `blogs`
 * container, and a server deployed before ADR 0064 answers with it. No page
 * shows that copy, whichever server is live.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPublicGetCache, fetchPublicContentItem } from './publicApi.js';

vi.mock('@/lib/functionsBase', () => ({
  requireFunctionsBase: () => 'https://api.test',
}));

const answer = (source) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, item: { id: 'example' }, source }),
    }))
  );

describe('fetchPublicContentItem', () => {
  beforeEach(() => clearPublicGetCache());
  afterEach(() => {
    clearPublicGetCache();
    vi.unstubAllGlobals();
  });

  it('counts an older copy as not found', async () => {
    answer('blogs');
    expect(await fetchPublicContentItem('example')).toBeNull();
  });

  it('gives a current piece', async () => {
    answer('content');
    expect(await fetchPublicContentItem('example')).toEqual({ id: 'example' });
  });
});
