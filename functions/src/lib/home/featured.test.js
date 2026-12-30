/**
 * What the home page features: stored in admin_config/home_featured through
 * the platform-settings routes, and read by the anonymous
 * GET public/home/featured. The load-bearing assertions: the setting refuses
 * a list past its bound, an item named twice, a malformed reference and any
 * field it does not name; a save is conditional like every other setting;
 * the audit row carries counts only; and the public answer is rebuilt from
 * named fields, which a failure can only empty, never fill.
 */
import { describe, it, expect, vi } from 'vitest';

import {
  DEFAULT_HOME_FEATURED,
  HOME_FEATURED_CACHE_SECONDS,
  createHomeFeaturedHandler,
  homeFeaturedFrom,
} from './featured.js';
import { HOME_FEATURED_SECTIONS, HOME_FEATURED_SECTION_NAMES } from '../public-read-rules.js';
import {
  HOME_FEATURED_CONFIG_ID,
  HOME_FEATURED_PART_MAX,
  emptyHomeFeatured,
  normalizeHomeFeatured,
} from './featured-settings.js';
import {
  PlatformSettingValidationError,
  createPlatformSettingsHandlers,
  presentSetting,
  resolveSetting,
} from '../platform-settings.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

const DESIGN = { provider: 'azure', slug: 'example-design' };
const OTHER_DESIGN = { provider: 'aws', slug: 'another-design' };
const TOOL = { id: 'example-tool' };
const CHOSEN = { designs: [DESIGN, OTHER_DESIGN], tools: [TOOL] };

describe('the home-featured setting', () => {
  it('is registered against admin_config/home_featured with empty lists as its default', () => {
    const spec = resolveSetting('home-featured');
    expect(spec.docId).toBe(HOME_FEATURED_CONFIG_ID);
    expect(HOME_FEATURED_CONFIG_ID).toBe('home_featured');
    expect(spec.empty()).toEqual({ designs: [], tools: [] });
    expect(emptyHomeFeatured()).toEqual({ designs: [], tools: [] });
  });

  it('names its sections, their bounds and the fields of a reference in one list', () => {
    expect(HOME_FEATURED_SECTION_NAMES).toEqual(['designs', 'tools']);
    expect(HOME_FEATURED_SECTIONS.designs).toEqual({ max: 3, keys: ['provider', 'slug'] });
    expect(HOME_FEATURED_SECTIONS.tools).toEqual({ max: 4, keys: ['id'] });
  });

  it('keeps the references in the order given', () => {
    expect(normalizeHomeFeatured(CHOSEN)).toEqual(CHOSEN);
    expect(normalizeHomeFeatured({ designs: [OTHER_DESIGN, DESIGN] }).designs).toEqual([
      OTHER_DESIGN,
      DESIGN,
    ]);
  });

  it('takes a missing section as empty, which is the site default', () => {
    expect(normalizeHomeFeatured({})).toEqual({ designs: [], tools: [] });
    expect(normalizeHomeFeatured({ tools: [TOOL] })).toEqual({ designs: [], tools: [TOOL] });
  });

  it('refuses a list longer than its section holds', () => {
    const tooManyDesigns = ['a', 'b', 'c', 'd'].map((slug) => ({ provider: 'azure', slug }));
    expect(() => normalizeHomeFeatured({ designs: tooManyDesigns })).toThrow(
      /designs holds at most 3 items/
    );
    const tooManyTools = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    expect(() => normalizeHomeFeatured({ tools: tooManyTools })).toThrow(
      /tools holds at most 4 items/
    );
  });

  it('refuses an item named twice', () => {
    expect(() => normalizeHomeFeatured({ designs: [DESIGN, { ...DESIGN }] })).toThrow(
      /designs names the same item twice/
    );
    expect(() => normalizeHomeFeatured({ tools: [TOOL, TOOL] })).toThrow(
      /tools names the same item twice/
    );
  });

  it('takes one slug under two providers as two items', () => {
    const same = [
      { provider: 'aws', slug: 'shared-name' },
      { provider: 'gcp', slug: 'shared-name' },
    ];
    expect(normalizeHomeFeatured({ designs: same }).designs).toEqual(same);
  });

  it.each([
    ['a provider the site does not have', { provider: 'example', slug: 'a' }],
    ['an inherited name as a provider', { provider: 'constructor', slug: 'a' }],
    ['a slug with a slash', { provider: 'azure', slug: 'a/b' }],
    ['a slug with capitals', { provider: 'azure', slug: 'Example' }],
    ['a slug with a space', { provider: 'azure', slug: 'a b' }],
    ['a slug with markup', { provider: 'azure', slug: '<b>' }],
    ['an empty slug', { provider: 'azure', slug: '' }],
    ['a slug that is not text', { provider: 'azure', slug: 5 }],
    ['a slug that is too long', { provider: 'azure', slug: 'a'.repeat(HOME_FEATURED_PART_MAX + 1) }],
    ['a missing slug', { provider: 'azure' }],
    ['a field the shape does not name', { ...DESIGN, title: 'Example' }],
    ['a reference that is not an object', 'azure/example-design'],
  ])('refuses %s', (_label, ref) => {
    expect(() => normalizeHomeFeatured({ designs: [ref] })).toThrow(PlatformSettingValidationError);
  });

  it('refuses a section that is not a list, an unknown section and a body that is not an object', () => {
    expect(() => normalizeHomeFeatured({ designs: DESIGN })).toThrow(/designs must be a list/);
    expect(() => normalizeHomeFeatured({ ...CHOSEN, heading: 'Example' })).toThrow(/Unknown field/);
    expect(() => normalizeHomeFeatured([])).toThrow(PlatformSettingValidationError);
  });

  it('presents a stored document by its lists and repairs an invalid one to empty', () => {
    const doc = { id: 'home_featured', configScope: ADMIN_CONFIG_PARTITION, ...CHOSEN };
    expect(presentSetting('home-featured', doc)).toMatchObject({ value: CHOSEN, stored: 'valid' });
    expect(presentSetting('home-featured', { ...doc, tools: [TOOL, TOOL] })).toMatchObject({
      value: { designs: [], tools: [] },
      stored: 'invalid',
    });
  });
});

describe('saving the home-featured setting', () => {
  const allowGuard = {
    requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
  };
  const fixed = { now: () => new Date('2026-12-30T12:00:00.000Z'), uuid: () => 'fixed-uuid' };
  const request = (body, ifMatch) => ({
    params: { setting: 'home-featured' },
    headers: new Headers(ifMatch ? { 'If-Match': ifMatch } : {}),
    json: async () => body,
  });
  const emptyStore = () => ({
    readDoc: vi.fn(async () => null),
    upsertDoc: vi.fn(async (_c, d) => d),
    createDoc: vi.fn(async (_c, d) => ({ ...d, _etag: '"e1"' })),
    replaceDocIfMatch: vi.fn(),
  });

  it('asks for the editor role, like the other settings on its tab', async () => {
    const guard = { requireRole: vi.fn(async () => ({ error: { status: 403, body: '{}' } })) };
    const store = emptyStore();
    const h = createPlatformSettingsHandlers({ guard, store, ...fixed });
    const res = await h.putSetting(request(CHOSEN), {});
    expect(res.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('creates the document on a first save and audits counts, never which items', async () => {
    const store = emptyStore();
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.putSetting(request(CHOSEN), {});
    expect(res.status).toBe(200);
    expect(store.createDoc).toHaveBeenCalledWith('admin_config', {
      id: 'home_featured',
      configScope: ADMIN_CONFIG_PARTITION,
      ...CHOSEN,
      updatedAt: '2026-12-30T12:00:00.000Z',
      updatedBy: 'u1',
    });
    const audit = store.upsertDoc.mock.calls.find(([c]) => c === 'admin_audit_logs')[1];
    expect(audit.details).toEqual({ setting: 'home-featured', designs: 2, tools: 1 });
    expect(JSON.stringify(audit)).not.toContain('example-design');
  });

  it('replaces a stored document only under the version the page read (412 otherwise)', async () => {
    const stored = { id: 'home_featured', ...CHOSEN, _etag: '"current"' };
    const store = {
      readDoc: vi.fn(async () => stored),
      upsertDoc: vi.fn(async (_c, d) => d),
      createDoc: vi.fn(),
      replaceDocIfMatch: vi.fn(async (_c, d) => ({ ...d, _etag: '"next"' })),
    };
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const stale = await h.putSetting(request({ designs: [] }, '"older"'), {});
    expect(stale.status).toBe(412);
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    const ok = await h.putSetting(request({ designs: [] }, '"current"'), {});
    expect(ok.status).toBe(200);
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(1);
  });

  it('answers 400 for a list past its bound and writes nothing', async () => {
    const store = emptyStore();
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const tools = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    const res = await h.putSetting(request({ tools }), {});
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/at most 4/);
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe('GET public/home/featured', () => {
  const makeContext = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
  async function call(readDoc) {
    const store = { readDoc: vi.fn(readDoc) };
    const context = makeContext();
    const res = await createHomeFeaturedHandler({ store })({ method: 'GET' }, context);
    return { res, body: JSON.parse(res.body), store, context };
  }

  it('answers only the references from the stored settings', async () => {
    const { res, body, store } = await call(async () => ({
      id: 'home_featured',
      configScope: ADMIN_CONFIG_PARTITION,
      ...CHOSEN,
      updatedBy: 'owner-oid',
      _etag: '"abc"',
    }));
    expect(res.status).toBe(200);
    expect(body).toEqual(CHOSEN);
    expect(store.readDoc).toHaveBeenCalledWith(
      'admin_config',
      'home_featured',
      ADMIN_CONFIG_PARTITION
    );
    for (const leak of ['owner-oid', 'updatedBy', '_etag', 'configScope']) {
      expect(res.body.includes(leak), leak).toBe(false);
    }
  });

  it('rebuilds each reference from its named fields, so nothing else can ride along', () => {
    const answer = homeFeaturedFrom({
      designs: [{ ...DESIGN, note: 'private' }],
      tools: [{ ...TOOL, note: 'private' }],
      extra: ['private'],
    });
    expect(answer).toEqual({ designs: [DESIGN], tools: [TOOL] });
  });

  it('is cacheable for five minutes', async () => {
    const { res } = await call(async () => null);
    expect(HOME_FEATURED_CACHE_SECONDS).toBe(300);
    expect(res.headers).toMatchObject({
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
    });
  });

  it('asks for no identity: a request with no headers and no context is answered', async () => {
    const store = { readDoc: vi.fn(async () => null) };
    const res = await createHomeFeaturedHandler({ store })({}, undefined);
    expect(res.status).toBe(200);
  });

  it('answers empty lists when nothing is saved yet, without a warning', async () => {
    const { body, context } = await call(async () => null);
    expect(body).toEqual({ ...DEFAULT_HOME_FEATURED });
    expect(body).toEqual({ designs: [], tools: [] });
    expect(context.warn).not.toHaveBeenCalled();
  });

  it('answers empty lists with 200, and logs why without the error text, when the read fails', async () => {
    const { res, body, context } = await call(async () => {
      throw new Error('Cosmos unavailable at secret-host');
    });
    expect(res.status).toBe(200);
    expect(body).toEqual({ designs: [], tools: [] });
    expect(context.warn).toHaveBeenCalledWith(expect.stringMatching(/settings read failed/));
    expect(context.warn.mock.calls.flat().join(' ')).not.toContain('secret-host');
  });

  it('answers empty lists, and logs the problem without a stored value, for a document that does not validate', async () => {
    const { body, context } = await call(async () => ({
      id: 'home_featured',
      designs: [{ provider: 'azure', slug: 'Not A Slug' }],
      tools: [],
    }));
    expect(body).toEqual({ designs: [], tools: [] });
    expect(context.warn).toHaveBeenCalledTimes(1);
    expect(context.warn.mock.calls[0][0]).not.toContain('Not A Slug');
  });
});
