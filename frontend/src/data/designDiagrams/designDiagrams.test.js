/**
 * Each drawn design, held to its page and to its own draw.io file.
 *
 * The picture, the numbers and what lights up are made together from one
 * draw.io file, but the page's words are edited on their own. These say so
 * when the two part: a step added to "How it works" with no number in the
 * picture, a part renamed, a picture redrawn without its data.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { architecturesByProvider } from '../architectures';
import { parseDrawioFile } from '@/lib/drawio/parseDrawio';
import { DRAWN_DESIGNS, designDiagram } from './index';
import { SIZED_DIAGRAMS, diagramPicture } from './sizes';

// The three files of a design, in public/diagrams/<provider>/.
const FOLDER = join(process.cwd(), 'public', 'diagrams');
const fileOf = (name) => join(FOLDER, name);

describe('designDiagram', () => {
  it('is null for a design nobody has drawn, and for a name that is not a provider', () => {
    expect(designDiagram('azure', 'no-such-design')).toBeNull();
    expect(designDiagram('constructor', 'name')).toBeNull();
  });
});

describe('the small list of picture sizes (sizes.js)', () => {
  it('has a row for every drawn design and for nothing else', () => {
    expect([...SIZED_DIAGRAMS].sort()).toEqual(
      DRAWN_DESIGNS.map(({ provider, slug }) => `${provider}/${slug}`).sort()
    );
    expect(diagramPicture('azure', 'no-such-design')).toBeNull();
    expect(diagramPicture('constructor', 'name')).toBeNull();
  });

  it.each(DRAWN_DESIGNS)(
    'gives $provider/$slug its picture at the size its data file states',
    ({ provider, slug }) => {
      const { picture, width, height } = designDiagram(provider, slug);
      expect(diagramPicture(provider, slug)).toEqual({ src: picture, width, height });
    }
  );
});

describe.each(DRAWN_DESIGNS)('the diagram of $provider/$slug', ({ provider, slug }) => {
  const diagram = designDiagram(provider, slug);
  const design = architecturesByProvider[provider]?.[slug];

  it('belongs to a design on the site, with words for everyone', () => {
    expect(design).toBeDefined();
    expect(diagram.alt.length).toBeGreaterThan(40);
    expect(diagram.caption.length).toBeGreaterThan(20);
  });

  it('ships its picture, its link preview and its source', () => {
    const name = `${provider}/${slug}`;
    expect(diagram.picture).toBe(`/diagrams/${name}.svg`);
    expect(diagram.sharePicture).toBe(`/diagrams/${name}.png`);
    expect(diagram.source).toBe(`/diagrams/${name}.drawio`);
    expect(existsSync(fileOf(`${name}.png`))).toBe(true);
    // A picture that names another file or runs a script would break, or worse.
    const svg = readFileSync(fileOf(`${provider}/${slug}.svg`), 'utf8');
    expect(svg).toContain(`viewBox="0 0 ${diagram.width} ${diagram.height}"`);
    expect(svg).not.toMatch(/<script|<foreignObject|href="(?!data:image\/)/i);
  });

  it('has one number for each step in "How it works"', () => {
    expect(diagram.steps).toHaveLength(design.howItWorks.length);
  });

  it('puts every number and every lit part where the draw.io file has it', async () => {
    const { shapes } = await parseDrawioFile(
      readFileSync(fileOf(`${provider}/${slug}.drawio`), 'utf8')
    );
    const byId = new Map(shapes.map((shape) => [shape.id, shape]));
    diagram.steps.forEach(({ at, partIds, parts }, i) => {
      const badge = byId.get(`step_${i + 1}`);
      expect(badge, `step_${i + 1}`).toBeDefined();
      expect(Math.abs(badge.centerX - at[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(badge.centerY - at[1])).toBeLessThanOrEqual(1);
      expect(partIds.length).toBeGreaterThan(0);
      partIds.forEach((id, n) => {
        const shape = byId.get(id);
        expect(shape, `${id}, lit in step ${i + 1}`).toBeDefined();
        const [x, y, w, h] = parts[n];
        // The lit box holds the shape and the words beside it.
        expect(x).toBeLessThanOrEqual(shape.absX);
        expect(y).toBeLessThanOrEqual(shape.absY);
        expect(x + w).toBeGreaterThanOrEqual(shape.absX + shape.width);
        expect(y + h).toBeGreaterThanOrEqual(shape.absY + shape.height);
      });
    });
  });
});
