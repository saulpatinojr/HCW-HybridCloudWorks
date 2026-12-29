/**
 * The style pack routes, from a zip to the pictures: who may do what, what is
 * kept of a pack and where, and that what is in use changes only when the owner
 * says so. The store and the blob container are in memory.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packZip } from '../../../test/style-pack-fixture.js';
import { memoryStore } from '../../../test/memory-store.js';
import { createStylePackHandlers } from './handlers.js';
import { STYLE_PACKS_CONFIG_ID, isStylePackSet } from './index-doc.js';
import { readDefaultPackSet, readPackSet, readTopicPackSet } from './library.js';

const NOW = new Date('2026-12-28T10:00:00.000Z');
const context = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };

function blobContainer() {
  const blobs = new Map();
  return {
    blobs,
    uploadBlob: vi.fn(async (container, path, body) => {
      if (blobs.has(path)) throw Object.assign(new Error('there'), { statusCode: 409, code: 'BlobAlreadyExists' });
      blobs.set(path, { container, body });
    }),
    readBlobForDelivery: vi.fn(async (_container, path) => blobs.get(path) ?? null),
    deleteBlob: vi.fn(async (_container, path) => void blobs.delete(path)),
  };
}

let store;
let blobs;
let guard;
let handlers;
beforeEach(() => {
  store = memoryStore({ 'image_prompt_pages/azure_blog': { id: 'azure_blog', pagePath: '/azure/blog', setName: 'Plain' } }, { query: ({ docs }) => docs });
  store.patchDoc = vi.fn(async (container, id, fields) => store.upsertDoc(container, { ...store.get(container, id), ...fields }));
  blobs = blobContainer();
  guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner', sub: 's' } })) };
  const renderPictures = vi.fn(async ({ only }) => (only ? ['hero'] : ['hero', 'square']).map((slot) => ({ slot, width: 1, height: 1, buffer: Buffer.from(slot) })));
  handlers = createStylePackHandlers({ guard, store, blobs, renderPictures, now: () => NOW, uuid: () => 'u' });
});

const request = ({ body = null, params = {}, query = {} } = {}) => {
  const text = JSON.stringify(body);
  return { params, query: new URLSearchParams(query), headers: new Headers({ 'content-length': String(text.length) }), json: async () => body, text: async () => text, body: new Response(text).body };
};
const ask = async (name, input) => {
  const { status, body } = await handlers[name](request(input), context);
  return { status, ...JSON.parse(body) };
};
const upload = (options) => ask('upload', { body: { dataBase64: packZip(options).toString('base64') } });
const change = (action, version, id = 'plain') => ask('change', { params: { id }, body: { action, version } });

describe('adding a pack', () => {
  it('keeps the zip in the private container and puts the first version in use', async () => {
    const added = await upload();
    expect(added).toMatchObject({ status: 200, added: { id: 'plain', version: '1.0.0' }, defaultPack: '' });
    expect(added.packs).toEqual([expect.objectContaining({ id: 'plain', active: '1.0.0', on: true, isDefault: false, pages: ['/azure/blog'] })]);
    const [[path, { container }]] = [...blobs.blobs];
    expect(container).toBe('content');
    expect(path).toMatch(/^style-packs\/plain\/1\.0\.0-[0-9a-f]{16}\.zip$/);
    // No answer says where a zip is, and no answer or audit row holds what is in one.
    expect(JSON.stringify([added, store.audit])).not.toMatch(/style-packs\/plain\/|Pick one object/);
    expect(store.audit).toEqual([expect.objectContaining({ action: 'style_pack_added', details: { version: '1.0.0' } })]);
  });

  it('is asked of a publisher, and looking of an editor', async () => {
    await upload();
    await ask('list');
    expect(guard.requireRole.mock.calls.map(([, role]) => role)).toEqual(['publisher', 'editor']);
    guard.requireRole.mockResolvedValue({ error: { status: 403, body: '{}' } });
    expect((await upload({ pack: { version: '2.0.0' } })).status).toBe(403);
    expect(blobs.blobs.size).toBe(1);
  });

  it('keeps nothing of a pack that is refused, and says why', async () => {
    const refused = await upload({ pack: { tilt: 900 } });
    expect(refused).toMatchObject({ status: 422, success: false });
    expect(refused.error).toContain('tilt');
    expect(blobs.blobs.size).toBe(0);
    expect(store.get('admin_config', STYLE_PACKS_CONFIG_ID)).toBeNull();
    expect((await ask('upload', { body: {} })).status).toBe(400);
  });

  it('can be tried again with the same zip, and never replaces a version with other contents', async () => {
    await upload();
    expect((await upload()).packs[0].versions).toHaveLength(1);
    const other = await upload({ pack: { tilt: 3 } });
    expect(other.status).toBe(409);
    expect(other.error).toContain('new version number');
    expect(blobs.blobs.size).toBe(1);
  });

  it('never takes over an image set the owner made, or the site’s own cover', async () => {
    await store.upsertDoc('image_prompt_sets', { id: 'Mine', name: 'Mine' });
    expect((await upload({ pack: { id: 'mine', name: 'Mine' } })).status).toBe(409);
    expect((await upload({ pack: { id: 'house', name: 'HCW cover' } })).status).toBe(409);
  });
});

describe('versions', () => {
  it('a newer one waits until the owner uses it, and the older one can be used again', async () => {
    await upload();
    const added = await upload({ pack: { version: '1.10.0' } });
    expect(added.packs[0]).toMatchObject({ active: '1.0.0', versions: [{ version: '1.10.0' }, { version: '1.0.0' }] });
    expect((await change('use', '1.10.0')).packs[0].active).toBe('1.10.0');
    expect((await change('use', '1.0.0')).packs[0].active).toBe('1.0.0');
    expect((await change('use', '9.9.9')).status).toBe(404);
  });

  it('keeps five, and never drops the one in use', async () => {
    await upload();
    for (let minor = 1; minor <= 6; minor += 1) await upload({ pack: { version: `1.${minor}.0` } });
    const [{ versions }] = (await ask('list')).packs;
    expect(versions.map(({ version }) => version)).toEqual(['1.6.0', '1.5.0', '1.4.0', '1.3.0', '1.0.0']);
    expect(blobs.blobs.size).toBe(5);
  });
});

describe('which pack is used', () => {
  it('none is the default until the owner says so', async () => {
    await upload();
    expect(await readDefaultPackSet(store)).toBeNull();
    expect((await change('makeDefault')).packs[0].isDefault).toBe(true);
    const set = await readDefaultPackSet(store);
    expect(isStylePackSet(set)).toBe(true);
    expect(set).toMatchObject({ name: 'Plain', stylePack: 'plain', packVersion: '1.0.0' });
    await change('clearDefault');
    expect(await readDefaultPackSet(store)).toBeNull();
  });

  it('one made for a topic is used for titles with that topic in them, while it is on', async () => {
    const setFor = async (title) => (await readTopicPackSet(store, title))?.name ?? null;
    await upload();
    expect((await upload({ pack: { id: 'pond', name: 'Pond', topics: ['Azure', 'Event Hubs'] } })).packs[1]).toMatchObject({ id: 'pond', topics: ['Azure', 'Event Hubs'] });
    expect(await setFor('What event hubs cost')).toBe('Pond');
    // Whole words only, and never the pack that names no topic.
    expect(await setFor('Azurelike tools')).toBeNull();
    // The longest topic says the most about the article.
    await upload({ pack: { id: 'wall', name: 'Wall', topics: ['Azure Firewall'] } });
    expect(await setFor('Azure Firewall rules')).toBe('Wall');
    expect(await setFor('Azure rules')).toBe('Pond');
    await change('turnOff', undefined, 'pond');
    expect(await setFor('Azure rules')).toBeNull();
  });

  it('takes its topics from the version in use', async () => {
    await upload();
    await upload({ pack: { version: '1.1.0', topics: ['Azure'] } });
    expect(await readTopicPackSet(store, 'Azure rules')).toBeNull();
    await change('use', '1.1.0');
    expect(await readTopicPackSet(store, 'Azure rules')).toMatchObject({ name: 'Plain', packVersion: '1.1.0' });
  });

  it('the default can be neither turned off nor removed', async () => {
    await upload();
    await change('makeDefault');
    expect((await change('turnOff')).status).toBe(409);
    expect((await ask('remove', { params: { id: 'plain' } })).status).toBe(409);
    await change('clearDefault');
    await change('turnOff');
    expect(await readPackSet(store, 'Plain')).toBeNull();
    await change('turnOn');
    expect(await readPackSet(store, 'Plain')).not.toBeNull();
  });

  it('removing one takes its zips and its pages', async () => {
    await upload();
    expect((await ask('remove', { params: { id: 'plain' } })).packs).toEqual([]);
    expect(blobs.blobs.size).toBe(0);
    expect(store.get('image_prompt_pages', 'azure_blog').setName).toBe('');
    expect((await ask('remove', { params: { id: 'plain' } })).status).toBe(404);
  });

  it('refuses a change it does not know, and one that another tab got to first', async () => {
    await upload();
    expect((await change('constructor')).status).toBe(400);
    store.fail('admin_config', STYLE_PACKS_CONFIG_ID, 'replaceDocIfMatch', Object.assign(new Error('precondition'), { code: 412 }));
    const late = await change('makeDefault');
    expect(late.status).toBe(409);
    expect(late.error).toContain('another tab');
  });
});

describe('the preview', () => {
  it('draws the first sample whole and a cover of the others, and stores nothing', async () => {
    await upload();
    const writes = blobs.uploadBlob.mock.calls.length;
    const shown = await ask('preview', { params: { id: 'plain' }, query: { version: '1.0.0' } });
    expect(shown.pictures.map(({ slot }) => slot)).toEqual(['hero', 'square', 'hero']);
    expect(shown.pictures[0].dataBase64).toBe(Buffer.from('hero').toString('base64'));
    expect(blobs.uploadBlob.mock.calls).toHaveLength(writes);
  });

  it('says so when the zip is gone', async () => {
    await upload({ pack: { id: 'gone', name: 'Gone' } });
    blobs.blobs.clear();
    const gone = await ask('preview', { params: { id: 'gone' } });
    expect(gone.status).toBe(404);
    expect(gone.error).toContain('Upload it again');
  });
});
