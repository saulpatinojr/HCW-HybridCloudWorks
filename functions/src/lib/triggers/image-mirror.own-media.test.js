/**
 * A talk or a certification that names a picture the site already holds (a
 * gallery picture or an upload, by the site's media route) links to it and
 * never downloads a second copy; and a new link replaces an older mirrored
 * picture on the public page (#1977).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createImageMirror,
  isLinkedField,
  mirrorBlobPath,
  isOwnMediaAddress,
  linkedImageField,
  ownMediaKind,
  ownSiteOrigins,
} from './image-mirror.js';
import { resolveImageUrl } from '../../../../frontend/src/pages/shared/about/certifications.js';

const GALLERY = '/api/public/media/covers/image-gallery/uploads/example-a.png';
const ENV = { PUBLIC_API_ORIGIN: 'https://api.example.com' };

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

const setup = (containers, env = ENV) => {
  const store = memStore(containers);
  const storage = { uploadBlob: vi.fn(async () => 'https://blob/x') };
  const fetchImage = vi.fn(async () => ({ buffer: Buffer.from('img'), contentType: 'image/png' }));
  const log = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { store, storage, fetchImage, log, mirror: createImageMirror({ store, storage, fetchImage, log, env }) };
};

describe('a picture the site already holds is linked, never copied (#1977)', () => {
  it("recognises the media route as a site path or on the site's own origins, and nothing else", () => {
    const origins = ownSiteOrigins(ENV);
    expect(origins).toEqual(['https://api.example.com', 'https://hybridcloudworks.com', 'https://www.hybridcloudworks.com']);
    expect(isOwnMediaAddress(GALLERY, origins)).toBe(true);
    expect(isOwnMediaAddress(`https://hybridcloudworks.com${GALLERY}`, origins)).toBe(true);
    expect(isOwnMediaAddress(`https://api.example.com${GALLERY}?v=2`, origins)).toBe(true);
    // Another host with the same path is someone else's picture (#1977 review).
    expect(isOwnMediaAddress(`https://other.example${GALLERY}`, origins)).toBe(false);
    expect(isOwnMediaAddress(`https://api.example.com${GALLERY}`, ownSiteOrigins({}))).toBe(false);
    expect(isOwnMediaAddress(`//other.example${GALLERY}`, origins)).toBe(false);
    expect(isOwnMediaAddress('https://cdn.example.com/badge.png', origins)).toBe(false);
    expect(isOwnMediaAddress('/api/public/media/not-a-container/x.png', origins)).toBe(false);
    expect(isOwnMediaAddress('ftp://example.com/api/public/media/covers/x.png', origins)).toBe(false);
    expect(isOwnMediaAddress(null, origins)).toBe(false);
  });

  it("downloads a picture on another host whose path looks like the site's media route", async () => {
    const outside = `https://other.example${GALLERY}`;
    const t = setup({ certifications: [{ id: 'c8', imageUrl: outside }] });
    expect(await t.mirror.mirror('certifications', t.store.data.certifications.get('c8'))).toEqual({
      mirrored: true,
      reason: 'mirrored',
    });
    expect(t.fetchImage).toHaveBeenCalledWith(outside);
    const path = mirrorBlobPath('c8', 'badge-image', outside, 'png');
    expect(t.store.data.certifications.get('c8').image[0]).toMatchObject({
      downloadURL: `/api/public/media/certifications/${path}`,
      ref: path,
    });
  });

  it("links a picture on the API's own origin and a site path", async () => {
    const onApi = `https://api.example.com${GALLERY}`;
    const t = setup({
      speakerevents: [{ id: 's7', eventImageUrl: onApi }],
      certifications: [{ id: 'c7', imageUrl: GALLERY }],
    });
    expect((await t.mirror.mirror('speakerevents', t.store.data.speakerevents.get('s7'))).reason).toBe('linked_own_media');
    expect((await t.mirror.mirror('certifications', t.store.data.certifications.get('c7'))).reason).toBe('linked_own_media');
    expect(t.fetchImage).not.toHaveBeenCalled();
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
      `/api/public/media/certifications/${mirrorBlobPath('c2', 'badge-image', 'https://cdn.example.com/new-badge.png', 'png')}`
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

  it('an emptied link field takes a linked picture off the public page, and deletes no file', async () => {
    const t = setup({ certifications: [{ id: 'c4', imageUrl: GALLERY }] });
    await t.mirror.mirror('certifications', t.store.data.certifications.get('c4'));
    const linked = t.store.data.certifications.get('c4');
    expect(isLinkedField(linked.image, linked.imageSourceUrl)).toBe(true);

    t.store.data.certifications.set('c4', { ...linked, imageUrl: '' });
    expect(await t.mirror.mirror('certifications', t.store.data.certifications.get('c4'))).toEqual({
      mirrored: false,
      reason: 'cleared_link',
    });
    const cleared = t.store.data.certifications.get('c4');
    expect(cleared.image).toBeUndefined();
    expect(cleared.imageSourceUrl).toBeUndefined();
    expect(resolveImageUrl(cleared)).toBeUndefined();
    // Nothing more to clear on the next delivery.
    expect((await t.mirror.mirror('certifications', cleared)).reason).toBe('not_external_url');
  });

  it('an emptied link field leaves a downloaded copy as it was', async () => {
    const mirrored = [{ downloadURL: '/api/public/media/certifications/c5/images/badge-image.png', ref: 'c5/images/badge-image.png' }];
    const t = setup({
      certifications: [{ id: 'c5', imageUrl: '', imageSourceUrl: 'https://cdn.example.com/b.png', image: mirrored }],
    });
    expect((await t.mirror.mirror('certifications', t.store.data.certifications.get('c5'))).reason).toBe('not_external_url');
    expect(t.store.patchDoc).not.toHaveBeenCalled();
    expect(isLinkedField(mirrored, 'https://cdn.example.com/b.png')).toBe(false);
  });

  it('writes nothing for a delivery that carries no version', async () => {
    const t = setup({ certifications: [{ id: 'c6', imageUrl: GALLERY }] });
    const { _etag: _ignored, ...noVersion } = t.store.data.certifications.get('c6');
    expect(await t.mirror.mirror('certifications', noVersion)).toEqual({ mirrored: false, reason: 'no_version' });
    expect(t.store.patchDoc).not.toHaveBeenCalled();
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

describe('a downloaded copy is written only on the version that was delivered (#2094 review)', () => {
  const OUTSIDE = 'https://cdn.example.com/badge.png';

  it('downloads and writes nothing for a delivery that carries no version', async () => {
    const t = setup({ certifications: [{ id: 'c10', imageUrl: OUTSIDE }] });
    const { _etag: _ignored, ...noVersion } = t.store.data.certifications.get('c10');
    expect(await t.mirror.mirror('certifications', noVersion)).toEqual({ mirrored: false, reason: 'no_version' });
    expect(t.fetchImage).not.toHaveBeenCalled();
    expect(t.storage.uploadBlob).not.toHaveBeenCalled();
    expect(t.store.patchDoc).not.toHaveBeenCalled();
  });

  it('writes with the delivered version', async () => {
    const t = setup({ certifications: [{ id: 'c11', imageUrl: OUTSIDE }] });
    expect((await t.mirror.mirror('certifications', t.store.data.certifications.get('c11'))).reason).toBe('mirrored');
    expect(t.store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: 'e1' });
  });

  it('leaves a record saved again meanwhile as the newer save left it, and keeps the uploaded file', async () => {
    const t = setup({ certifications: [{ id: 'c12', imageUrl: OUTSIDE }] });
    const delivered = t.store.data.certifications.get('c12');
    const newer = { ...delivered, imageUrl: 'https://cdn.example.com/newer.png', _etag: 'e2' };
    t.store.data.certifications.set('c12', newer);
    t.storage.deleteBlob = vi.fn();

    expect(await t.mirror.mirror('certifications', delivered)).toEqual({ mirrored: false, reason: 'changed_since_read' });
    expect(t.storage.uploadBlob).toHaveBeenCalledTimes(1);
    expect(t.storage.deleteBlob).not.toHaveBeenCalled();
    expect(t.store.data.certifications.get('c12')).toEqual(newer);
    const warned = t.log.warn.mock.calls.flat().join(' ');
    expect(warned).toContain('changed after this delivery');
    expect(warned).not.toContain('c12');
    expect(warned).not.toContain('cdn.example.com');
  });
});

describe('a link to a private container of the site is left as it is (#2094 review)', () => {
  const PRIVATE = '/api/public/media/speakerevents/s1/images/event-image.png';

  it('tells a public file from a private one', () => {
    const origins = ownSiteOrigins(ENV);
    expect(ownMediaKind(GALLERY, origins)).toBe('public');
    expect(ownMediaKind(PRIVATE, origins)).toBe('private');
    expect(ownMediaKind(`https://api.example.com${PRIVATE}`, origins)).toBe('private');
    expect(isOwnMediaAddress(PRIVATE, origins)).toBe(false);
    expect(ownMediaKind('https://cdn.example.com/x.png', origins)).toBe('');
  });

  it('neither links nor downloads it, as a site path or a whole address', async () => {
    for (const value of [PRIVATE, `https://api.example.com${PRIVATE}`]) {
      const t = setup({ certifications: [{ id: 'c20', imageUrl: value }] });
      expect(await t.mirror.mirror('certifications', t.store.data.certifications.get('c20'))).toEqual({
        mirrored: false,
        reason: 'private_media',
      });
      expect(t.fetchImage).not.toHaveBeenCalled();
      expect(t.store.patchDoc).not.toHaveBeenCalled();
    }
  });
});

describe('an address with a user name or password is never linked (#2094 review)', () => {
  const withCredentials = `https://example-user:example-pass@api.example.com${GALLERY}`;

  it('is not the site\'s own media', () => {
    const origins = ownSiteOrigins(ENV);
    expect(isOwnMediaAddress(withCredentials, origins)).toBe(false);
    expect(ownMediaKind(withCredentials, origins)).toBe('');
    expect(isOwnMediaAddress('https://example-user@api.example.com' + GALLERY, origins)).toBe(false);
  });

  it('is not linked, so the credentials are never copied into the picture field', async () => {
    const t = setup({ certifications: [{ id: 'c30', imageUrl: withCredentials }] });
    const answer = await t.mirror.mirror('certifications', t.store.data.certifications.get('c30'));
    expect(answer.reason).not.toBe('linked_own_media');
    const image = t.store.data.certifications.get('c30').image || [];
    expect(JSON.stringify(image)).not.toContain('example-pass');
  });
});


describe('each outside source gets its own file (#1977)', () => {
  it('names the file after a short hash of the source, the same for the same source', () => {
    const a = mirrorBlobPath('s1', 'event-image', 'https://cdn.example.com/a.png', 'png');
    const b = mirrorBlobPath('s1', 'event-image', 'https://cdn.example.com/b.png', 'png');
    expect(a).toMatch(/^s1\/images\/event-image-[0-9a-f]{12}\.png$/);
    expect(b).not.toBe(a);
    expect(mirrorBlobPath('s1', 'event-image', 'https://cdn.example.com/a.png', 'png')).toBe(a);
  });

  it('an older download that finishes last writes its own file, not the newer picture', async () => {
    const older = 'https://cdn.example.com/older.png';
    const newer = 'https://cdn.example.com/newer.png';
    const t = setup({ speakerevents: [{ id: 's20', eventImageUrl: older }] });
    const olderDelivery = t.store.data.speakerevents.get('s20');
    // The newer source is saved and mirrored first.
    t.store.data.speakerevents.set('s20', { ...olderDelivery, eventImageUrl: newer, _etag: 'e2' });
    expect((await t.mirror.mirror('speakerevents', t.store.data.speakerevents.get('s20'))).reason).toBe('mirrored');
    // The older download then finishes: its upload goes to its own file, and
    // the guarded write leaves the record on the newer picture.
    expect((await t.mirror.mirror('speakerevents', olderDelivery)).reason).toBe('changed_since_read');
    const paths = t.storage.uploadBlob.mock.calls.map((call) => call[1]);
    expect(paths).toEqual([
      mirrorBlobPath('s20', 'event-image', newer, 'png'),
      mirrorBlobPath('s20', 'event-image', older, 'png'),
    ]);
    expect(t.store.data.speakerevents.get('s20').images[0].ref).toBe(paths[0]);
  });
});

describe('an existing downloaded copy of a gallery picture is relinked (#1977)', () => {
  const copy = (id) => [
    { downloadURL: `/api/public/media/certifications/${id}/images/badge-image.png`, ref: `${id}/images/badge-image.png` },
  ];

  it('links a record whose marker already names the gallery address but whose field holds a copy', async () => {
    const t = setup({ certifications: [{ id: 'c30', imageUrl: GALLERY, imageSourceUrl: GALLERY, image: copy('c30') }] });
    expect(await t.mirror.mirror('certifications', t.store.data.certifications.get('c30'))).toEqual({
      mirrored: false,
      linked: true,
      reason: 'linked_own_media',
    });
    expect(t.store.data.certifications.get('c30').image).toEqual(linkedImageField(GALLERY));
    expect(t.fetchImage).not.toHaveBeenCalled();
    // Linked once: the next delivery changes nothing.
    expect((await t.mirror.mirror('certifications', t.store.data.certifications.get('c30'))).reason).toBe(
      'unchanged_in_event'
    );
    expect(t.store.patchDoc).toHaveBeenCalledTimes(1);
  });

  it('does the same for a talk', async () => {
    const t = setup({
      speakerevents: [{ id: 's30', eventImageUrl: GALLERY, eventImageSourceUrl: GALLERY, images: [{ downloadURL: GALLERY, ref: 's30/images/event-image.png' }] }],
    });
    expect((await t.mirror.mirror('speakerevents', t.store.data.speakerevents.get('s30'))).reason).toBe('linked_own_media');
    expect(t.store.data.speakerevents.get('s30').images).toEqual(linkedImageField(GALLERY));
  });

  it('a stale delivery changes nothing', async () => {
    const t = setup({ certifications: [{ id: 'c31', imageUrl: GALLERY, imageSourceUrl: GALLERY, image: copy('c31') }] });
    const delivered = { ...t.store.data.certifications.get('c31'), _etag: 'older' };
    expect((await t.mirror.mirror('certifications', delivered)).reason).toBe('changed_since_read');
    expect(t.store.data.certifications.get('c31').image).toEqual(copy('c31'));
  });

  it('an outside picture whose marker matches is not downloaded again', async () => {
    const outside = 'https://cdn.example.com/badge.png';
    const t = setup({ certifications: [{ id: 'c32', imageUrl: outside, imageSourceUrl: outside, image: copy('c32') }] });
    expect((await t.mirror.mirror('certifications', t.store.data.certifications.get('c32'))).reason).toBe(
      'unchanged_in_event'
    );
    expect(t.fetchImage).not.toHaveBeenCalled();
  });
});
