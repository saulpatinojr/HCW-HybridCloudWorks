/**
 * An article the owner took down can still have a copy in the older `blogs`
 * container, and the server answers with it. An article page asks for current
 * articles only, so that copy is not shown; the other detail pages still
 * accept it.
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

  it('leaves out an older copy when only current pieces are wanted', async () => {
    answer('blogs');
    expect(await fetchPublicContentItem('example', { currentOnly: true })).toBeNull();
    expect(await fetchPublicContentItem('example')).toEqual({ id: 'example' });
  });

  it('gives a current piece either way', async () => {
    answer('content');
    expect(await fetchPublicContentItem('example', { currentOnly: true })).toEqual({
      id: 'example',
    });
  });
});
