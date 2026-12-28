import { describe, expect, it } from 'vitest';
import { boxAround, frameParts } from './frameParts';

const PICTURE = { width: 1600, height: 900 };
const PHONE = { width: 320, height: 180 };

describe('boxAround', () => {
  it('is the smallest box that holds every part', () => {
    expect(
      boxAround([
        [100, 200, 50, 50],
        [300, 100, 100, 40],
      ])
    ).toEqual({ left: 100, top: 100, width: 300, height: 150 });
  });
});

describe('frameParts', () => {
  it('enlarges the parts until they fill the frame, and centres them', () => {
    // 400 of 1600 units across: four times larger fills the frame.
    const { x, y, scale } = frameParts([[600, 400, 400, 100]], PICTURE, PHONE);
    expect(scale).toBeCloseTo(4);
    // The middle of the parts (800, 450) lands on the middle of the frame.
    expect(800 * 0.2 * scale + x).toBeCloseTo(160);
    expect(450 * 0.2 * scale + y).toBeCloseTo(90);
  });

  it('stops at the edge of the picture, so no empty strip shows', () => {
    const corner = frameParts([[0, 0, 400, 100]], PICTURE, PHONE);
    expect(corner.x).toBe(0);
    expect(corner.y).toBe(0);
    const far = frameParts([[1500, 850, 100, 50]], PICTURE, PHONE);
    expect(far.x).toBeCloseTo(320 * (1 - far.scale));
    expect(far.y).toBeCloseTo(180 * (1 - far.scale));
  });

  it('never enlarges past the limit, and never shrinks the picture', () => {
    expect(frameParts([[10, 10, 5, 5]], PICTURE, PHONE, 5).scale).toBe(5);
    expect(frameParts([[0, 0, 1600, 900]], PICTURE, PHONE).scale).toBe(1);
  });

  it('leaves the picture alone when there is nothing to frame or no frame yet', () => {
    const still = { x: 0, y: 0, scale: 1 };
    expect(frameParts([], PICTURE, PHONE)).toEqual(still);
    expect(frameParts([[1, 1, 1, 1]], PICTURE, { width: 0, height: 0 })).toEqual(still);
  });
});
