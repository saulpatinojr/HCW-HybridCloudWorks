/**
 * The "Add a block" form's rules. The boxes and the way they become a block
 * are the Editor's (features/editor); what differs is that a draft starts from
 * empty boxes. The Editor fills them with sample text, and a sample figure
 * ("40% lower cost") left in an article would read as a real one.
 */
import { INITIAL_FORM, buildPayloadFromForm } from '@/features/editor/hooks/moduleFormModel';

/** An empty form for a type. A spacer has a style and no text, so it keeps one. */
export function emptyBlockForm(type = 'fact') {
  return { ...INITIAL_FORM, type, content: type === 'spacer' ? 'gradient' : '' };
}

/** The "Did you know?" box: a callout with its small label already written. */
export const didYouKnowForm = () => ({
  ...emptyBlockForm('callout'),
  align: 'right',
  eyebrow: 'Did you know?',
});

const filled = (value) => Boolean(String(value || '').trim());
const isWebAddress = (value) => /^https?:\/\/[^\s/]+/i.test(String(value || '').trim());

/**
 * What each type still needs, in the owner's words, or '' when it is complete.
 * The same rules the server holds a block to (functions content-modules.js).
 */
const MISSING = {
  links: ({ links = [] }) =>
    links.length && links.every((link) => filled(link.title) && isWebAddress(link.url))
      ? ''
      : 'Write each link as - [Title](https://address).',
  picture: ({ imageUrl }) =>
    filled(imageUrl) && (isWebAddress(imageUrl) || imageUrl.startsWith('/'))
      ? ''
      : 'Paste the address of the image.',
  video: ({ videoUrl }) => (isWebAddress(videoUrl) ? '' : 'Paste the address of the video.'),
  spacer: () => '',
  pull_quote: ({ text }) => (filled(text) ? '' : 'Write the sentence to quote.'),
  stat_board: ({ stats = [] }) =>
    stats.length >= 2 &&
    stats.length <= 4 &&
    stats.every((stat) => filled(stat.value) && filled(stat.label))
      ? ''
      : 'Write 2 to 4 lines, each with a value and a label.',
  comparison: ({ columns = [], rows = [] }) =>
    columns.length >= 2 && rows.length && rows.every((row) => row.length === columns.length)
      ? ''
      : 'Write a heading line and at least one row, with the same number of columns in each.',
  timeline: ({ steps = [] }) =>
    steps.length >= 2 && steps.every((step) => filled(step.title))
      ? ''
      : 'Write at least 2 steps, one per line.',
  callout: ({ title, body }) =>
    filled(title) && filled(body) ? '' : 'Write a title and the detail.',
};

/** The block the form makes, and what it still needs ('' when it can be added). */
export function blockFromForm(form) {
  const block = buildPayloadFromForm(form);
  const check = Object.hasOwn(MISSING, form.type)
    ? MISSING[form.type]
    : ({ content }) => (filled(content) ? '' : 'Write the text of the block.');
  const missing = check(block);
  // The tag that ends a block, typed inside one, would cut it short.
  const closesEarly = JSON.stringify(block).includes('</module>');
  return { block, missing: missing || (closesEarly ? 'Take </module> out of the text.' : '') };
}
