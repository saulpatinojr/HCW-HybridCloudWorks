/**
 * Writes the PNG copies of the HCW logo from its SVG drawings.
 *
 * The SVG files in public/icons/hcw are the logo. A few places cannot take an
 * SVG (a phone's home screen, a link preview, older browsers' tabs), so this
 * draws the PNGs they use. Run it after changing the logo, and commit what it
 * writes:
 *
 *   npm run logo:generate
 */
import '../../scripts/lib/require-new-node.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const DIR = join(PUBLIC, 'icons', 'hcw');

const MIDNIGHT = '#3d497b';
const PAGE = '#f9fafc';

/** The drawing inside an SVG file, without its own <svg> element and title. */
function inner(file) {
  return readFileSync(join(DIR, file), 'utf8')
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<title>[\s\S]*?<\/title>/, '');
}

/** The file's own width and height, from its viewBox. */
function sizeOf(file) {
  const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(readFileSync(join(DIR, file), 'utf8'));
  return [Number(w), Number(h)];
}

/** `file` drawn in the middle of a box, `part` of the box's width across, over `background`. */
function placed(file, { width, height, part, background, recolour = (svg) => svg }) {
  const [w, h] = sizeOf(file);
  const scale = (width * part) / w;
  const x = (width - w * scale) / 2;
  const y = (height - h * scale) / 2;
  const box = background ? `<rect width="${width}" height="${height}" fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${box}<g transform="translate(${x} ${y}) scale(${scale})">${recolour(inner(file))}</g></svg>`;
}

/** White cloud and pale data, for the midnight blue tile. */
const onTile = (svg) => svg.replaceAll('#3d497b', '#ffffff').replaceAll('#7182c9', '#b9c7f3');

const tile = { width: 512, height: 512, part: 0.62, background: MIDNIGHT, recolour: onTile };

export const PNG_FILES = Object.freeze({
  // The address the old logo had. Links from outside the site may still ask
  // for it, so it stays, with the new logo in it.
  'icons/hcw-logo.png': { svg: () => placed('symbol.svg', tile), width: 512 },
  'icons/hcw/logo_blk_md.png': {
    svg: () => placed('logo-stacked-one-color.svg', { width: 1500, height: 1500, part: 0.8 }),
    width: 1500,
  },
  'icons/hcw/apple-touch-icon.png': { svg: () => placed('symbol.svg', tile), width: 180 },
  'icons/hcw/favicon-48.png': {
    svg: () => readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8').replace(/@media[\s\S]*?\}\}/, ''),
    width: 48,
  },
  // What a chat app or a social site shows beside a link to the site.
  'images/hcw-share.png': {
    svg: () =>
      placed('logo-stacked.svg', { width: 1200, height: 630, part: 0.52, background: PAGE }),
    width: 1200,
  },
});

if (import.meta.main) {
  for (const [file, { svg, width }] of Object.entries(PNG_FILES)) {
    const png = new Resvg(svg(), { fitTo: { mode: 'width', value: width } }).render().asPng();
    writeFileSync(join(PUBLIC, file), png);
    console.log(`${file}: ${width}px wide, ${png.length} bytes`);
  }
}
