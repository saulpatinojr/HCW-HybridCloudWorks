/**
 * A talk or a certification that names a picture the site already holds (a
 * gallery picture or an upload, by the site's media route) links to it and
 * never downloads a second copy; and a new link replaces an older mirrored
 * picture on the public page (#1977).
 */
import { describe, expect, it, vi } from 'vitest';
import { createImageMirror, isOwnMediaAddress, linkedImageField } from './image-mirror.js';
import { resolveImageUrl } from '../../../../frontend/src/pages/shared/about/certifications.js';

const GALLERY = '/api/public/media/covers/image-gallery/uploads/example-a.png';

function memStore(containers = {}) {
  const data = Object.fromEntries(
    Object.entries(containers).map(([k, v]) => [k, new Map(v.map((d) => [d.id, { _etag: 'e1', ...d }]))])
  );
  const get = (c) => (data[c] ||= new Map());
  return {
    data,
    readDoc: vi.fn(async (c, id) => get(c).get(id) || null),
    patchDoc: vi.fn(async (c, id, updates, options = {}) => {
      const current = get(c).get(id);
      if (options.ifMatch && current?._etag !== options.ifMatch) {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      }
      const next = { ...current, ...updates, _etag: `${current?._etag || 'e'}+` };
      get(c).set(id, next);
      return next;
    }),
  };
}

const setup = (containers) => {
  const store = memStore(containers);
  const storage = { uploadBlob: vi.fn(async () => 'https://blob/x') };
  const fetchImage = vi.fn(async () => ({ buffer: Buffer.from('img'), contentType: 'image/png' }));
  const log = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { store, storage, fetchImage, log, mirror: createImageMirror({ store, storage, fetchImage, log }) };
};

describe('a picture the site already holds is linked, never copied (#1977)', () => {
  it('recognises the media route, relative or on any host, and nothing else', () => {
    expect(isOwnMediaAddress(GALLERY)).toBe(true);
    expect(isOwnMediaAddress(`https://hybridcloudworks.com${GALLERY}`)).toBe(true);
    expect(isOwnMediaAddress(`https://api.example.com${GALLERY}?v=2`)).toBe(true);
    expect(isOwnMediaAddress('https://cdn.example.com/badge.png')).toBe(false);
    expect(isOwnMediaAddress('/api/public/media/not-a-container/x.png')).toBe(false);
    expect(isOwnMediaAddress('ftp://example.com/api/public/media/covers/x.png')).toBe(false);
    expect(isOwnMediaAddress(null)).toBe(false);
  });

  it('a talk stores a link to the gallery picture, with no download and no upload', async () => {
    const address = `https://hybridcloudworks.com${GALLERY}`;
    const t = setup({ speakerevents: [{ id: 's1', eventImageUrl: address }] });
    const result = await t.mirror.mirror('speakerevents', t.store.data.speakerevents.get('s1'));
    expect(result).toEqual({ mirrored: false, linked: true, reason: 'linked_own_media' });
    expect(t.fetchImage).not.toHaveBeenCalled();
    expect(t.storage.uploadBlob).not.toHaveBeenCalled();
    const saved = t.store.data.speakerevents.get('s1');
    expect(saved.images).toEqual([{ downloadURL: address, name: 'example-a.png' }]);
    expect(saved.images[0]).not.toHaveProperty('ref');
    expect(saved.eventImageSourceUrl).toBe(address);
    expect(t.store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: 'e1' });
    // The marker stops the next delivery of the same value.
    expect((await t.mirror.mirror('speakerevents', saved)).reason).toBe('unchanged_in_event');
  });

  it('a certification that already has a mirrored badge shows the new link on the public page', async () => {
    const t = setup({
      certifications: [
        {
          id: 'c1',
          imageUrl: GALLERY,
          imageSourceUrl: 'https://cdn.example.com/old-badge.png',
          image: [
            {
              downloadURL: '/api/public/media/certifications/c1/images/badge-image.png',
              name: 'badge-image.png',
              ref: 'c1/images/badge-image.png',
            },
          ],
        },
      ],
    });
    const before = t.store.data.certifications.get('c1');
    expect(resolveImageUrl(before)).toBe('/api/public/media/certifications/c1/images/badge-image.png');

    await t.mirror.mirror('certifications', before);
    const after = t.store.data.certifications.get('c1');
    expect(after.image).toEqual([{ downloadURL: GALLERY, name: 'example-a.png' }]);
    expect(resolveImageUrl(after)).toBe(GALLERY);
    expect(t.fetchImage).not.toHaveBeenCalled();
  });

  it('an outside link on a certification is still downloaded and replaces the older picture', async () => {
    const t = setup({
      certifications: [{ id: 'c2', imageUrl: 'https://cdn.example.com/new-badge.png', image: [{ downloadURL: GALLERY }] }],
    });
    const result = await t.mirror.mirror('certifications', t.store.data.certifications.get('c2'));
    expect(result).toEqual({ mirrored: true, reason: 'mirrored' });
    expect(t.fetchImage).toHaveBeenCalledWith('https://cdn.example.com/new-badge.png');
    expect(resolveImageUrl(t.store.data.certifications.get('c2'))).toBe(
      '/api/public/media/certifications/c2/images/badge-image.png'
    );
  });

  it('leaves a record saved again since the delivery alone; that save brings its own', async () => {
    const t = setup({ certifications: [{ id: 'c3', imageUrl: GALLERY }] });
    const delivered = { ...t.store.data.certifications.get('c3'), _etag: 'older' };
    expect(await t.mirror.mirror('certifications', delivered)).toEqual({
      mirrored: false,
      reason: 'changed_since_read',
    });
    expect(t.store.data.certifications.get('c3').image).toBeUndefined();
  });

  it('the older blogs store is left as it was: a site path there is not linked', async () => {
    const t = setup({ blogs: [{ id: 'b1', contentImageUrl: GALLERY }] });
    expect(await t.mirror.mirror('blogs', t.store.data.blogs.get('b1'))).toEqual({
      mirrored: false,
      reason: 'not_external_url',
    });
    expect(t.store.patchDoc).not.toHaveBeenCalled();
  });

  it('the linked field names the file by its last segment, and carries no ref', () => {
    expect(linkedImageField(GALLERY)).toEqual([{ downloadURL: GALLERY, name: 'example-a.png' }]);
  });

  it('writes a content-free log line', async () => {
    const t = setup({ speakerevents: [{ id: 's9', eventImageUrl: GALLERY }] });
    await t.mirror.mirror('speakerevents', t.store.data.speakerevents.get('s9'));
    const lines = t.log.log.mock.calls.map((call) => call.join(' '));
    expect(lines.some((line) => line.includes('Linked a site picture'))).toBe(true);
    expect(lines.join(' ')).not.toContain('s9');
    expect(lines.join(' ')).not.toContain('example-a');
  });
});
