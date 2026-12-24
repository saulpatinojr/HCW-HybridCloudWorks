/**
 * The one rule for what a document's reading may write into a form
 * (scanFill.js). Every name here is made up.
 */
import { describe, expect, it } from 'vitest';
import { fillBoxes, fillWords } from './scanFill';

describe('fillBoxes', () => {
  it('fills an empty box and remembers which document wrote it', () => {
    const result = fillBoxes(
      { title: '', date: '  ' },
      {},
      { title: 'A talk', date: '2026-04-02' },
      'doc-1'
    );
    expect(result.patch).toEqual({ title: 'A talk', date: '2026-04-02' });
    expect(result.wrote.title).toEqual({ text: 'A talk', from: 'doc-1' });
    expect(result.filled).toEqual(['title', 'date']);
    expect(result.kept).toEqual([]);
  });

  it('never replaces what was typed', () => {
    const result = fillBoxes({ title: 'Mine' }, {}, { title: 'Theirs' }, 'doc-1');
    expect(result.patch).toEqual({});
    expect(result.kept).toEqual(['title']);
  });

  it('lets the same document correct its own answer when read again', () => {
    const wrote = { title: { text: 'First', from: 'doc-1' } };
    const result = fillBoxes({ title: 'First' }, wrote, { title: 'Second' }, 'doc-1');
    expect(result.patch).toEqual({ title: 'Second' });
  });

  it('does not replace what another document filled', () => {
    const wrote = { title: { text: 'First', from: 'doc-1' } };
    const result = fillBoxes({ title: 'First' }, wrote, { title: 'Second' }, 'doc-2');
    expect(result.patch).toEqual({});
    expect(result.kept).toEqual(['title']);
    expect(result.wrote.title.from).toBe('doc-1');
  });

  it('treats a box edited after a reading as typed', () => {
    const wrote = { title: { text: 'First', from: 'doc-1' } };
    const result = fillBoxes({ title: 'First, edited' }, wrote, { title: 'Second' }, 'doc-1');
    expect(result.patch).toEqual({});
  });

  it('leaves a box alone when the reading has nothing for it', () => {
    const wrote = { title: { text: 'First', from: 'doc-1' } };
    const result = fillBoxes({ title: 'First', url: '' }, wrote, { title: '', url: '' }, 'doc-1');
    expect(result.patch).toEqual({});
    expect(result.filled).toEqual([]);
    expect(result.kept).toEqual([]);
  });
});

describe('fillWords', () => {
  it('says what was filled and what was left', () => {
    expect(fillWords(['Title', 'Date'], ['URL'])).toBe(
      'Filled from this document: Title, Date. Already filled, left as it was: URL.'
    );
    expect(fillWords([], [])).toBe('Nothing new was filled from this document.');
  });
});
