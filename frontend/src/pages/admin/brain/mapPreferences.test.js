import { beforeEach, describe, expect, it } from 'vitest';
import {
  PALETTES,
  loadAppearance,
  saveAppearance,
  normalizeAppearance,
  nodeHeading,
  paletteFor,
  inkOn,
} from './mapPreferences';
beforeEach(() => localStorage.clear());
describe('map presentation preferences', () => {
  it('retains a short heading independently of the complete title and body', () => {
    const item = {
      title: 'A longer complete idea title stays available for editing',
      body: 'The entire idea remains here.',
      properties: { heading: 'Recovery practice' },
    };
    expect(nodeHeading(item)).toBe('Recovery practice');
    expect(nodeHeading({ title: item.title }).split(/\s+/)).toHaveLength(4);
    expect(item.body).toBe('The entire idea remains here.');
  });
  it('saves only bounded style values and rejects invalid CSS colors', () => {
    saveAppearance({
      palette: 'warm',
      fontSize: 10,
      colourBy: 'recency',
      colors: { note: '#075985', reference: 'url(https://invalid.test)' },
      privateBody: 'Never persist this',
    });
    expect(loadAppearance()).toEqual({
      palette: 'warm',
      fontSize: 10,
      colourBy: 'recency',
      colors: { note: '#075985' },
    });
    expect(localStorage.getItem('hcw.brain.map.appearance.v1')).not.toContain('Never persist');
    expect(normalizeAppearance({ palette: 'unknown', fontSize: 100 })).toMatchObject({
      palette: null,
      fontSize: 14,
    });
    localStorage.setItem('hcw.brain.map.appearance.v1', 'invalid json');
    expect(loadAppearance()).toMatchObject({ palette: null, fontSize: 11 });
  });
  it('keeps the colour mode bounded and defaults to subject', () => {
    expect(loadAppearance().colourBy).toBe('subject');
    expect(normalizeAppearance({ colourBy: 'recency' }).colourBy).toBe('recency');
    expect(normalizeAppearance({ colourBy: 'mood' }).colourBy).toBe('subject');
    expect(normalizeAppearance({}).colourBy).toBe('subject');
    saveAppearance({ colourBy: 'nonsense' });
    expect(loadAppearance().colourBy).toBe('subject');
  });
  it('does not take the old default, saved with every change, for a choice', () => {
    const key = 'hcw.brain.map.appearance.v1';
    localStorage.setItem(key, JSON.stringify({ palette: 'warm', colourBy: 'type' }));
    expect(loadAppearance()).toMatchObject({ palette: 'warm', colourBy: 'subject' });
    localStorage.setItem(key, JSON.stringify({ colourBy: 'recency' }));
    expect(loadAppearance().colourBy).toBe('recency');
    saveAppearance({ colourBy: 'type' });
    expect(loadAppearance().colourBy).toBe('type');
  });
  it('uses Night in the dark theme and Cloud in the light one until a scheme is chosen (#1987)', () => {
    expect(loadAppearance().palette).toBeNull();
    expect(paletteFor(loadAppearance(), true)).toBe('night');
    expect(paletteFor(loadAppearance(), false)).toBe('cloud');
    for (const chosen of Object.keys(PALETTES)) {
      expect(paletteFor({ palette: chosen }, true)).toBe(chosen);
      expect(paletteFor({ palette: chosen }, false)).toBe(chosen);
    }
  });
});

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the map legend stays readable on every scheme (#1987)', () => {
  // The legend's words are the scheme's muted colour over the canvas, a
  // gradient from its glow colour to its background; both ends are checked.
  // Computed, not seen in a browser.
  it.each(Object.entries(PALETTES))('%s: legend text is at least 4.5 to 1', (_key, scheme) => {
    expect(contrast(scheme.muted, scheme.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(scheme.muted, scheme.glow)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(scheme.text, scheme.background)).toBeGreaterThanOrEqual(4.5);
  });
  // An icon or a shape needs 3 to 1 (WCAG non-text contrast).
  it.each(Object.entries(PALETTES))('%s: nodes and their icons are at least 3 to 1', (_k, s) => {
    for (const fill of [...s.subjects, ...Object.values(s.nodes)]) {
      expect(contrast(fill, s.background)).toBeGreaterThanOrEqual(3);
      expect(contrast(inkOn(fill), fill)).toBeGreaterThanOrEqual(3);
    }
  });
});
