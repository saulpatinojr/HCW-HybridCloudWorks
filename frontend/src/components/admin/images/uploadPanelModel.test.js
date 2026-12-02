/**
 * The non-rendering half of UploadPanel (ADR 0033): the queue skips what the
 * public container refuses and uploads the rest in order, and the sentences
 * the panel reports with say what they used to say inline.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { postJSON } from '@/lib/api';
import {
  buildGalleryUploadData,
  importedMessage,
  importProblem,
  isHttpUrl,
  parseTagList,
  runUploadQueue,
  uploadOne,
  uploadedMessage,
} from './uploadPanelModel';

vi.mock('@/lib/api', () => ({
  postJSON: vi.fn(async (route) =>
    route.startsWith('cms/uploads/') ? { url: '/api/public/media/covers/made-up.png' } : {}
  ),
}));

const png = (name = 'hero.png') =>
  new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
const svg = () => new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });

describe('runUploadQueue', () => {
  it('uploads the good files in order and names the rejected one', async () => {
    const upload = vi.fn(async (file) => file.name);
    const result = await runUploadQueue(
      [png('a.png'), svg(), png('b.png')],
      { folder: 'x' },
      upload
    );
    expect(result.uploaded).toEqual(['a.png', 'b.png']);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatch(/^logo\.svg: /);
    // The index is the position in the queue, so the file numbers stay stable.
    expect(upload.mock.calls.map(([, index]) => index)).toEqual([0, 2]);
  });

  it('records per-file failures and continues uploading the remaining files', async () => {
    const first = png('bad.png');
    const second = png('good.png');
    const upload = vi.fn(async (file) => {
      if (file.name === 'bad.png') throw new Error('no public URL');
      return file.name;
    });
    const result = await runUploadQueue([first, second], {}, upload);
    expect(result.uploaded).toEqual(['good.png']);
    expect(result.failed).toEqual([{ file: first, name: 'bad.png', error: 'no public URL' }]);
    expect(result.rejected).toEqual([]);
  });
});

describe('buildGalleryUploadData', () => {
  const options = { provider: '', slot: '', tags: [], rename: '', pullTags: false, folder: '' };

  it('takes the extension from the declared type and defaults the folder', () => {
    const data = buildGalleryUploadData({ file: png('photo.jfif'), index: 0, ...options });
    expect(data.extension).toBe('png');
    expect(data.storagePath).toMatch(/^image-gallery\/manual\/.*-photo-001\.png$/);
    expect(data.title).toBe('photo');
    expect(data.folder).toBe('default');
  });

  it('pulls tags from a hyphenated filename when asked, without duplicates', () => {
    const data = buildGalleryUploadData({
      file: png('aws-hero-diagram.png'),
      index: 1,
      ...options,
      tags: ['aws'],
      pullTags: true,
    });
    expect(data.allTags).toEqual(['aws', 'hero', 'diagram']);
  });

  it('refuses a type the gallery cannot store', () => {
    expect(() => buildGalleryUploadData({ file: svg(), index: 0, ...options })).toThrow(
      /logo\.svg/
    );
  });
});

describe('the helpers', () => {
  it('parse a tag line into lower-case tags', () => {
    expect(parseTagList(' Cloud, ,edge ')).toEqual(['cloud', 'edge']);
    expect(parseTagList('')).toEqual([]);
  });

  it('accept only full http(s) URLs for import', () => {
    expect(isHttpUrl('https://example.com/a.png')).toBe(true);
    expect(isHttpUrl('HTTP://example.com/a.png')).toBe(true);
    expect(isHttpUrl('example.com/a.png')).toBe(false);
  });

  it('word the upload and import summaries', () => {
    expect(uploadedMessage(1, 'aws')).toBe('1 image uploaded to the aws folder.');
    expect(uploadedMessage(2, 'aws')).toBe('2 images uploaded to the aws folder.');
    expect(importedMessage({ width: 800, height: 600, format: 'webp' }, 'aws')).toBe(
      'Imported 800 × 600 WEBP into the aws folder.'
    );
    expect(importedMessage({ format: 'png' }, 'default')).toBe(
      'Imported PNG into the default folder.'
    );
  });

  it('tell a duplicate (409) apart from a failed import', () => {
    const dup = Object.assign(new Error('Already in the gallery as img-1'), { status: 409 });
    expect(importProblem(dup)).toBe(
      'Already in the gallery as img-1. Search the gallery for it instead of importing twice.'
    );
    expect(importProblem(new Error('timeout'))).toBe('Import failed: timeout');
    expect(importProblem('boom')).toBe('Import failed: boom');
  });
});

describe('camera details are removed before a file goes to public storage', () => {
  const REFUSED =
    'This browser could not prepare the photo. Try a JPEG or PNG, or another browser.';
  const options = {
    folder: 'default',
    provider: '',
    slot: '',
    tags: [],
    rename: '',
    pullTags: false,
  };
  const file = (type, name) => new File([new Uint8Array([9, 9, 9, 9])], name, { type });
  const uploads = () => postJSON.mock.calls.filter(([route]) => route.startsWith('cms/uploads/'));

  /** A browser that can redraw an image: the copy has new bytes and no camera details. */
  function stubRedraw({ fail = false } = {}) {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        if (fail) throw new Error('cannot decode');
        return { width: 4, height: 2, close: vi.fn() };
      })
    );
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return { drawImage: vi.fn() };
        }
        async convertToBlob({ type }) {
          return new Blob([new Uint8Array([1])], { type });
        }
      }
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    postJSON.mockClear();
  });

  for (const [type, name] of [
    ['image/jpeg', 'photo.jpg'],
    ['image/png', 'shot.png'],
    ['image/webp', 'pic.webp'],
    ['image/avif', 'pic.avif'],
  ]) {
    it(`uploads nothing when the image cannot be redrawn: ${type}`, async () => {
      stubRedraw({ fail: true });
      await expect(uploadOne(file(type, name), 0, options)).rejects.toThrow(REFUSED);
      expect(postJSON).not.toHaveBeenCalled();
    });
  }

  it('uploads nothing when the browser has no way to redraw an image', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(uploadOne(file('image/jpeg', 'photo.jpg'), 0, options)).rejects.toThrow(REFUSED);
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('the queue keeps such a file as failed, with the reason, and goes on', async () => {
    stubRedraw({ fail: true });
    const result = await runUploadQueue(
      [file('image/jpeg', 'photo.jpg'), file('image/gif', 'loop.gif')],
      options
    );
    expect(result.failed).toEqual([expect.objectContaining({ name: 'photo.jpg', error: REFUSED })]);
    expect(result.uploaded).toEqual(['loop.gif']);
  });

  it('uploads the redrawn copy, never the original bytes', async () => {
    stubRedraw();
    await uploadOne(file('image/jpeg', 'photo.jpg'), 0, options);
    const [[, body]] = uploads();
    expect(body.contentType).toBe('image/jpeg');
    // One byte: the redrawn copy. The original was four.
    expect(atob(body.dataBase64)).toHaveLength(1);
  });

  it('stores an AVIF as a JPEG copy', async () => {
    stubRedraw();
    await uploadOne(file('image/avif', 'pic.avif'), 0, options);
    const [[, body]] = uploads();
    expect(body.contentType).toBe('image/jpeg');
    expect(body.path).toMatch(/\.jpg$/);
  });

  it('uploads a GIF as it is, so an animation keeps moving', async () => {
    stubRedraw({ fail: true });
    await uploadOne(file('image/gif', 'loop.gif'), 0, options);
    const [[, body]] = uploads();
    expect(body.contentType).toBe('image/gif');
    expect(atob(body.dataBase64)).toHaveLength(4);
  });
});
