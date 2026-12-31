/**
 * Former addresses (ADR 0063): what a move puts on the piece, through each of
 * the three writes that can move one, and that nothing else can write it.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  MAX_FORMER_ADDRESSES,
  cleanFormerAddresses,
  formerAddressUpdate,
  isPiecePath,
} from './former-addresses.js';
import { createContentUpdateHandler } from './content-update.js';
import { CHANGED_SINCE_READ } from './content-status-transition.js';
import { validateAndNormalizeUpdateContentItemUpdates } from './content-update-validation.js';
import { withoutServerFields } from './content-create-fields.js';
import { createPublishHandlers, SET_SLUG_REASON } from './publish.js';

const NOW = '2026-12-30T12:00:00.000Z';
const EARLIER = '2026-11-01T00:00:00.000Z';
const url = (path) => `https://hybridcloudworks.com${path}`;
const live = (over = {}) => ({
  id: 'example-1',
  _etag: '"v1"',
  contentStatus: 'published',
  Live: true,
  cloudProvider: 'Azure',
  'Cloud Provider': 'Azure',
  slug: 'old-name',
  Slug: 'old-name',
  curatedSubpagePath: '/azure/blog/old-name',
  slugPageUrl: url('/azure/blog/old-name'),
  ...over,
});
const paths = (update) => update.formerAddresses?.map((row) => row.path);
const renamed = (slug, path) => ({ slug, Slug: slug, curatedSubpagePath: path, slugPageUrl: url(path) });

describe('formerAddressUpdate', () => {
  it('keeps the address a new slug leaves', () => {
    expect(formerAddressUpdate(live(), renamed('new-name', '/azure/blog/new-name'), NOW)).toEqual({
      formerAddresses: [{ path: '/azure/blog/old-name', until: NOW }],
    });
  });

  it('keeps every address of a piece that moved more than once, newest first', () => {
    const before = live({ formerAddresses: [{ path: '/azure/blog/first-name', until: EARLIER }] });
    expect(paths(formerAddressUpdate(before, renamed('new-name', '/azure/blog/new-name'), NOW))).toEqual([
      '/azure/blog/old-name',
      '/azure/blog/first-name',
    ]);
  });

  it('takes an address off the list when the piece moves back to it', () => {
    const before = live({ formerAddresses: [{ path: '/azure/blog/new-name', until: EARLIER }] });
    expect(paths(formerAddressUpdate(before, renamed('new-name', '/azure/blog/new-name'), NOW))).toEqual([
      '/azure/blog/old-name',
    ]);
  });

  it('keeps the address a new provider leaves, although the stored address has not moved', () => {
    const update = { cloudProvider: 'Aws', 'Cloud Provider': 'Aws' };
    expect(paths(formerAddressUpdate(live(), update, NOW))).toEqual(['/azure/blog/old-name']);
  });

  it('keeps the stored address too when a later slug change leaves it under the old provider', () => {
    const before = live({ cloudProvider: 'Aws', 'Cloud Provider': 'Aws' });
    expect(paths(formerAddressUpdate(before, renamed('new-name', '/azure/blog/new-name'), NOW)).sort()).toEqual([
      '/aws/blog/old-name',
      '/azure/blog/new-name',
      '/azure/blog/old-name',
    ]);
  });

  it('keeps the address a new publish target leaves', () => {
    expect(paths(formerAddressUpdate(live(), { publishTarget: 'framework' }, NOW))).toEqual([
      '/azure/blog/old-name',
    ]);
  });

  it('writes nothing for an edit that does not move the piece, or for one that was never live', () => {
    expect(formerAddressUpdate(live(), { Title: 'Another title' }, NOW)).toEqual({});
    const draft = live({ contentStatus: 'inspected', Live: false, curatedSubpagePath: '', slugPageUrl: '' });
    expect(formerAddressUpdate(draft, { cloudProvider: 'Aws', 'Cloud Provider': 'Aws' }, NOW)).toEqual({});
  });

  it('still keeps the address of a piece that is taken down and then moved', () => {
    const down = live({ contentStatus: 'inspected', Live: false });
    expect(paths(formerAddressUpdate(down, renamed('new-name', '/azure/blog/new-name'), NOW))).toEqual([
      '/azure/blog/old-name',
    ]);
  });
});

describe('cleanFormerAddresses', () => {
  it.each([
    'https://elsewhere.example/azure/blog/x',
    '//elsewhere.example/blog/x',
    '/\\elsewhere.example',
    '/azure/blog/../../admin',
    '/azure/blog/x?next=https://elsewhere.example',
    '/azure/blog/x/y',
    '/examplecloud/blog/x',
    '/azure/education/labs',
    '/admin/blog/x',
    '/azure/blog/',
    '',
    null,
    42,
  ])('refuses %j', (path) => {
    expect(isPiecePath(path)).toBe(false);
    expect(cleanFormerAddresses([{ path, until: NOW }])).toEqual([]);
  });

  it('answers an empty list for anything that is not one', () => {
    for (const value of [undefined, null, 'x', {}, [null, 'x', 7]]) expect(cleanFormerAddresses(value)).toEqual([]);
  });

  it('is bounded: the oldest addresses drop off', () => {
    const many = Array.from({ length: MAX_FORMER_ADDRESSES + 5 }, (_, i) => ({
      path: `/azure/blog/name-${i}`,
      until: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    }));
    const kept = cleanFormerAddresses(many);
    expect(kept).toHaveLength(MAX_FORMER_ADDRESSES);
    expect(kept[0].path).toBe(`/azure/blog/name-${many.length - 1}`);
  });
});

describe('who can write formerAddresses', () => {
  const sent = [{ path: '/azure/blog/anything', until: NOW }];

  it('a save that names it is refused, whole or by a dotted path, whoever sends it', () => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ formerAddresses: sent })).toThrow(/protected field/);
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ 'formerAddresses.0': sent[0] })).toThrow(/dot/);
  });

  it('a create leaves it out', () => {
    expect(withoutServerFields({ Title: 'Example', formerAddresses: sent })).toEqual({ Title: 'Example' });
  });
});

describe('the writes that move a piece', () => {
  const clock = { now: () => new Date(NOW), uuid: () => 'fixed' };
  const storeWith = (doc, over = {}) => ({
    readDoc: vi.fn(async () => doc),
    patchDoc: vi.fn(async () => ({})),
    upsertDoc: vi.fn(async (_container, row) => row),
    queryDocs: vi.fn(async () => []),
    ...over,
  });
  const guard = { requireRole: async () => ({ user: { oid: 'u1' }, role: 'editor', error: null }) };
  const save = (store, updates) =>
    createContentUpdateHandler({ guard, store, ...clock })(
      { headers: { get: () => null }, json: async () => ({ contentId: 'example-1', updates }) },
      { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    );

  it('the Slug control keeps the old address in the same guarded write', async () => {
    const store = storeWith(live());
    const { processPublishContent } = createPublishHandlers({ guard, store, ...clock });
    const result = await processPublishContent('example-1', { reason: SET_SLUG_REASON, slug: 'new-name' });
    expect(result).toMatchObject({ moved: true, slug: 'new-name' });
    expect(result.fields).not.toContain('formerAddresses');
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    const [, , patch, options] = store.patchDoc.mock.calls[0];
    expect(patch).toMatchObject({ slug: 'new-name', formerAddresses: [{ path: '/azure/blog/old-name', until: NOW }] });
    expect(options).toEqual({ ifMatch: '"v1"' });
  });

  it('a save that changes the provider of a live piece keeps it, under the version that was read', async () => {
    const store = storeWith(live());
    expect((await save(store, { cloudProvider: 'AWS' })).status).toBe(200);
    const [, , patch, options] = store.patchDoc.mock.calls[0];
    expect(paths(patch)).toEqual(['/azure/blog/old-name']);
    expect(options).toEqual({ ifMatch: '"v1"' });
  });

  it('that save answers 409 when the piece changed in between', async () => {
    const lost = Object.assign(new Error('Precondition failed'), { code: 412 });
    const res = await save(storeWith(live(), { patchDoc: vi.fn().mockRejectedValue(lost) }), { cloudProvider: 'AWS' });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: CHANGED_SINCE_READ, code: 'CONFLICT' });
  });

  it('any other save is written as before: no list, no guard', async () => {
    const store = storeWith(live());
    await save(store, { Title: 'Another title' });
    const call = store.patchDoc.mock.calls[0];
    expect(call).toHaveLength(3);
    expect(call[2]).not.toHaveProperty('formerAddresses');
  });
});
