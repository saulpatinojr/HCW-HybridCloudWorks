/**
 * draw.mjs — draws an article's pictures from a form, anywhere: for a slide, a
 * social post, or an article that is not on the site yet. It needs Node and
 * nothing else.
 *
 *   node scripts/covers/draw.mjs <form.json> <folder>
 *   node scripts/covers/draw.mjs --guide [Folio|Neo-flat]
 *
 * The first writes one SVG for each picture (cover, square, mini-1…) and
 * form.json, the form as it was drawn. The second prints how to fill in a
 * form. An example is in docs/content/cover-style.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { coverBriefPrompt } from '../../functions/src/lib/cover-style/brief.js';
import { checkForm } from '../../functions/src/lib/cover-style/kit/form.js';
import { drawSet } from '../../functions/src/lib/cover-style/kit/picture.js';
import { LOGOS, STYLES } from '../../functions/src/lib/cover-style/kit/values.js';

const [first, second] = process.argv.slice(2);
if (first === '--guide') {
  const style = second === STYLES.neo ? STYLES.neo : STYLES.folio;
  console.log(`${coverBriefPrompt(style)}\n\nFor this script the form also says "style": "${style}" and "provider": one of ${Object.keys(LOGOS).join(', ')} or none.`);
} else if (!first || !second) {
  console.error('Usage: node scripts/covers/draw.mjs <form.json> <folder>');
  process.exitCode = 1;
} else {
  const form = checkForm(JSON.parse(readFileSync(first, 'utf8')));
  if (!form.title.length) throw new Error('The form has no title.');
  mkdirSync(second, { recursive: true });
  for (const { name, svg } of drawSet(form)) writeFileSync(join(second, `${name}.svg`), svg);
  writeFileSync(join(second, 'form.json'), `${JSON.stringify(form, null, 2)}\n`);
  console.log(`Drew ${2 + form.minis.length} pictures in ${form.style} to ${second}`);
}
