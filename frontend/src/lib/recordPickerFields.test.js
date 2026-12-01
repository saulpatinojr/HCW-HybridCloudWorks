/**
 * The record picker's extra fields (#1984). What must hold: only the names
 * a source has are asked for, each once and in the source's order; a read
 * with nothing extra has no `fields` in it at all; the search box says what
 * is searched; and every field a source lists has words for that label.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));

const { RECORD_SOURCES } = await import('@/lib/recordSources');
const { FIELD_WORDS, askedFields, namesIn, readOptions, searchLabel } =
  await import('./recordPickerFields');

describe('askedFields', () => {
  it('is empty when the form names nothing', () => {
    expect(askedFields('content')).toBe('');
    expect(askedFields('content', [], '')).toBe('');
    expect(askedFields('content', undefined, undefined)).toBe('');
  });

  it('keeps the names the source has and leaves out the rest', () => {
    expect(askedFields('content', ['summary', 'examCode', 'not-a-field'])).toBe('summary');
    expect(askedFields('speaking', ['summary'])).toBe('');
    expect(askedFields('not-a-source', ['summary'])).toBe('');
  });

  it('adds the field the form shows on each row, once', () => {
    expect(askedFields('content', undefined, 'summary')).toBe('summary');
    expect(askedFields('content', ['summary'], 'summary')).toBe('summary');
  });

  it('answers in the source’s own order, whatever order the form wrote', () => {
    const own = RECORD_SOURCES.find((source) => source.id === 'certifications').fields;
    expect(own.length).toBeGreaterThan(1);
    expect(askedFields('certifications', [...own].reverse())).toBe(own.join(','));
  });

  it('gives the same text for the same names, so two draws compare as equal', () => {
    expect(askedFields('content', ['summary'])).toBe(askedFields('content', ['summary']));
  });
});

describe('namesIn and readOptions', () => {
  const plain = { q: '', technology: '', limit: 50 };

  it('read the names back as a list', () => {
    expect(namesIn('')).toEqual([]);
    expect(namesIn('summary')).toEqual(['summary']);
    expect(namesIn('examCode,studyGuideUrl')).toEqual(['examCode', 'studyGuideUrl']);
  });

  it('leave `fields` off altogether when nothing extra is asked for', () => {
    expect(Object.keys(readOptions(plain, ''))).toEqual(['q', 'technology', 'limit']);
  });

  it('add the names when some are asked for, and change nothing else', () => {
    expect(readOptions(plain, 'summary')).toEqual({ ...plain, fields: ['summary'] });
  });
});

describe('searchLabel', () => {
  it('says what the search text is looked for in', () => {
    expect(searchLabel('')).toBe('Search titles');
    expect(searchLabel('summary')).toBe('Search titles and summaries');
    expect(searchLabel('examCode,studyGuideUrl')).toBe(
      'Search titles, exam codes and study guide links'
    );
  });

  it('has words for every extra field a source lists', () => {
    const listed = RECORD_SOURCES.flatMap((source) => source.fields);
    expect(listed.length).toBeGreaterThan(0);
    for (const name of listed) expect(FIELD_WORDS[name], name).toEqual(expect.any(String));
  });
});
