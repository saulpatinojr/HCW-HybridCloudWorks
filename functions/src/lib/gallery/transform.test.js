import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { transformImageBuffer, validateTransformOptions } from './transform.js';

async function samplePng(width = 200, height = 100) {
  return sharp({
    create: { width, height, channels: 4, background: { r: 24, g: 120, b: 220, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

describe('validateTransformOptions', () => {
  it('accepts valid defaults and rejects invalid rotate/format/crop', () => {
    expect(validateTransformOptions({}).ok).toBe(true);
    expect(validateTransformOptions({ rotate: 45 }).ok).toBe(false);
    expect(validateTransformOptions({ format: 'svg' }).ok).toBe(false);
    expect(validateTransformOptions({ crop: { left: -1, top: 0, width: 10, height: 10 } }).ok).toBe(false);
  });
});

describe('transformImageBuffer', () => {
  it('crops, rotates, resizes, and encodes to WebP with accurate metadata', async () => {
    const input = await samplePng(200, 100);
    // Rotating 90° turns 200x100 into 100x200; crop 80x160; resize maxWidth 40 -> 40x80.
    const out = await transformImageBuffer(input, {
      rotate: 90,
      crop: { left: 10, top: 20, width: 80, height: 160 },
      maxWidth: 40,
      format: 'webp',
      quality: 80,
    });
    expect(out.ok).toBe(true);
    expect(out.width).toBe(40);
    expect(out.height).toBe(80);
    expect(out.format).toBe('webp');
    expect(out.contentType).toBe('image/webp');
    expect(out.bytes).toBe(out.buffer.length);
    expect(out.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects crop rectangles outside the oriented image bounds', async () => {
    const input = await samplePng(100, 100);
    const out = await transformImageBuffer(input, {
      crop: { left: 50, top: 50, width: 80, height: 80 },
    });
    expect(out.ok).toBe(false);
    expect(out.status).toBe(400);
  });
});

describe('a photo that is stored sideways with a tag saying which way is up', () => {
  // 40 wide, 20 high in the file, tagged "turn a quarter clockwise to view":
  // a viewer shows it 20 wide, 40 high.
  async function taggedSideways() {
    return sharp({
      create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 30, b: 30 } },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
  }

  it('is turned upright before anything else, and the tag is not kept', async () => {
    const input = await taggedSideways();
    expect((await sharp(input).metadata()).orientation).toBe(6);

    const out = await transformImageBuffer(input, { format: 'jpeg' });
    expect(out).toMatchObject({ ok: true, width: 20, height: 40 });
    expect((await sharp(out.buffer).metadata()).orientation).toBeUndefined();
  });

  it('a rotation and a crop are measured on the upright picture', async () => {
    const input = await taggedSideways();
    const turned = await transformImageBuffer(input, { rotate: 90, format: 'png' });
    expect(turned).toMatchObject({ ok: true, width: 40, height: 20 });

    // Upright it is 20 x 40, so a crop 20 wide and 30 high fits; on the raw
    // 40 x 20 pixels it would not.
    const cropped = await transformImageBuffer(input, {
      crop: { left: 0, top: 5, width: 20, height: 30 },
      format: 'png',
    });
    expect(cropped).toMatchObject({ ok: true, width: 20, height: 30 });
  });
});
