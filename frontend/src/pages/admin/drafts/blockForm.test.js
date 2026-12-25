import { describe, expect, it } from 'vitest';
import { JSON_MODULE_TYPES, RAW_MODULE_TYPES } from '@/lib/moduleParser';
import { blockFromForm, didYouKnowForm, emptyBlockForm } from './blockForm';

const missing = (type, fields = {}) =>
  blockFromForm({ ...emptyBlockForm(type), ...fields }).missing;

describe('the add-a-block form', () => {
  it.each([...RAW_MODULE_TYPES, ...JSON_MODULE_TYPES].filter((type) => type !== 'spacer'))(
    'starts %s empty and refuses it empty, so no sample text reaches an article',
    (type) => {
      expect(emptyBlockForm(type).content).toBe('');
      expect(missing(type)).not.toBe('');
    }
  );

  it.each([
    ['fact', { content: 'True.' }],
    ['spacer', {}],
    ['links', { content: '- [Docs](https://learn.microsoft.com/azure)' }],
    ['picture', { imageUrl: 'https://example.com/a.png' }],
    ['video', { videoUrl: 'https://www.youtube.com/watch?v=abc' }],
    ['pull_quote', { content: 'One sentence.' }],
    ['stat_board', { content: '55 s | to load\n75 | tokens a second' }],
    ['comparison', { content: 'What | A | B\nCost | $ | $$' }],
    ['timeline', { content: 'Plan\nMove :: in waves' }],
    ['callout', { title: 'Check this', content: 'Detail.' }],
  ])('accepts a complete %s', (type, fields) => {
    expect(missing(type, fields)).toBe('');
  });

  it.each([
    ['links', { content: 'just words' }],
    ['links', { content: '- [Docs](javascript:alert(1))' }],
    ['stat_board', { content: '55 s | to load' }],
    ['comparison', { content: 'What | A | B\nCost | $' }],
    ['timeline', { content: 'Only one' }],
    ['fact', { content: 'ends </module> early' }],
  ])('refuses an incomplete %s', (type, fields) => {
    expect(missing(type, fields)).not.toBe('');
  });

  it('starts a "Did you know?" box as a callout with its label written', () => {
    const { block } = blockFromForm({ ...didYouKnowForm(), title: 'T', content: 'B' });
    expect(block).toEqual({
      type: 'callout',
      align: 'right',
      title: 'T',
      body: 'B',
      eyebrow: 'Did you know?',
    });
  });
});
