/**
 * The technology names the record picker shows and filters by (#1985). What
 * must hold: a name on the portal's provider list is read in that list's
 * spelling whatever its capitals, so a certification's lower-case vendor and
 * a program's or talk's stored name are one name; any other name is left
 * exactly as it is; and the filter starts on the first preferred name the
 * source uses, or on none.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDER_OPTIONS } from '@/config/admin';
import { VENDOR_LABELS } from '@/lib/certIssuers';
import { hasPreference, inListSpelling, listSpelling, startTechnology } from './recordTechnology';

const STORED = PROVIDER_OPTIONS.map((option) => option.value);
const [FIRST, SECOND, THIRD] = STORED;

describe('listSpelling', () => {
  it('answers every name on the provider list as the list stores it, whatever its capitals', () => {
    for (const stored of STORED) {
      expect(listSpelling(stored)).toBe(stored);
      expect(listSpelling(stored.toLowerCase())).toBe(stored);
      expect(listSpelling(stored.toUpperCase())).toBe(stored);
      expect(listSpelling(` ${stored.toLowerCase()} `)).toBe(stored);
    }
  });

  it('leaves a name the list does not have exactly as it is', () => {
    for (const name of ['other', 'Example Cloud', 'example cloud', 'Example Vendor Inc', '']) {
      expect(listSpelling(name)).toBe(name);
    }
  });

  it('answers a value that is not text as it is', () => {
    for (const value of [undefined, null, 7, ['Azure']]) {
      expect(listSpelling(value)).toBe(value);
    }
  });

  it('reads each certification vendor key that the provider list also names in the list’s spelling, and leaves the rest', () => {
    // The certification form's own vendor keys (lib/certIssuers.js). A key the
    // provider list has under the same name is the same vendor; one it does
    // not have stays as stored, so the server's filter still finds its rows.
    const lowerStored = new Map(STORED.map((stored) => [stored.toLowerCase(), stored]));
    const shared = Object.keys(VENDOR_LABELS).filter((key) => lowerStored.has(key));
    // Guards the test itself: the two lists do share vendors, and not all of them.
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.length).toBeLessThan(Object.keys(VENDOR_LABELS).length);
    for (const key of Object.keys(VENDOR_LABELS)) {
      expect(listSpelling(key), key).toBe(lowerStored.get(key) ?? key);
    }
  });
});

describe('inListSpelling: one answer of the list, read in one spelling', () => {
  const lower = (name) => name.toLowerCase();

  it('reads the source’s names and each row’s own in the list’s spelling', () => {
    const answer = {
      rows: [
        { id: 'cert-1', title: 'Example Certification', technology: lower(FIRST) },
        { id: 'cert-2', title: 'Another Example Certification', technology: 'other' },
      ],
      total: 2,
      technologies: [lower(FIRST), 'other'],
    };
    expect(inListSpelling(answer)).toEqual({
      rows: [
        { id: 'cert-1', title: 'Example Certification', technology: FIRST },
        { id: 'cert-2', title: 'Another Example Certification', technology: 'other' },
      ],
      total: 2,
      technologies: [FIRST, 'other'],
    });
  });

  it('reads a row’s whole list as well, for a kind of record that names several', () => {
    const answer = {
      rows: [
        {
          id: 'event-1',
          title: 'Example Talk',
          technology: lower(SECOND),
          technologies: [lower(SECOND), 'Example Cloud', THIRD],
        },
      ],
      total: 1,
      technologies: ['Example Cloud', lower(SECOND), THIRD],
    };
    const read = inListSpelling(answer);
    expect(read.rows[0].technology).toBe(SECOND);
    expect(read.rows[0].technologies).toEqual([SECOND, 'Example Cloud', THIRD]);
    expect(read.technologies).toEqual(['Example Cloud', SECOND, THIRD]);
  });

  it('hands back a row that already has the list’s spelling as the very same object', () => {
    const rows = [
      { id: 'event-1', title: 'Example Talk', technology: FIRST, technologies: [FIRST] },
      { id: 'event-2', title: 'Another Example Talk', technology: '' },
      { id: 'recording-1', title: 'Example Recording' },
    ];
    const read = inListSpelling({ rows, total: 3, technologies: [FIRST] });
    read.rows.forEach((row, index) => expect(row).toBe(rows[index]));
    // A row with no technology of its own gains no such field.
    expect(Object.keys(read.rows[2])).toEqual(['id', 'title']);
  });

  it('keeps everything else of a row whose name it respells', () => {
    const row = {
      id: 'cert-1',
      title: 'Example Certification',
      date: '2026-08-14',
      url: 'https://example.com/verify',
      technology: lower(FIRST),
      examCode: 'EX-100',
    };
    const [read] = inListSpelling({ rows: [row], total: 1, technologies: [] }).rows;
    expect(read).toEqual({ ...row, technology: FIRST });
    // The row the server sent is not changed.
    expect(row.technology).toBe(lower(FIRST));
  });

  it('names each technology once when two spellings of one name arrive', () => {
    const read = inListSpelling({
      rows: [],
      total: 0,
      technologies: [lower(FIRST), FIRST, 'other'],
    });
    expect(read.technologies).toEqual([FIRST, 'other']);
  });

  it('keeps the count of rows that matched', () => {
    expect(inListSpelling({ rows: [], total: 41, technologies: [] }).total).toBe(41);
  });
});

describe('startTechnology: where the filter starts', () => {
  const named = [FIRST, THIRD, 'Example Cloud', 'other'];

  it('is the first preferred name, in the form’s order, that the source names', () => {
    expect(startTechnology([THIRD, FIRST], named)).toBe(THIRD);
    expect(startTechnology([FIRST, THIRD], named)).toBe(FIRST);
    // The first is not named by this source, so the second is used.
    expect(startTechnology([SECOND, THIRD], named)).toBe(THIRD);
  });

  it('is "All technologies" when the source names none of them', () => {
    expect(startTechnology([SECOND], named)).toBe('');
    expect(startTechnology([SECOND, 'A Vendor Nobody Names'], named)).toBe('');
    expect(startTechnology([FIRST], [])).toBe('');
  });

  it('is "All technologies" when the form names none', () => {
    for (const none of [[], '', undefined, null, [''], ['  '], [null, 7]]) {
      expect(startTechnology(none, named), JSON.stringify(none)).toBe('');
    }
  });

  it('still takes one name on its own', () => {
    expect(startTechnology(FIRST, named)).toBe(FIRST);
    expect(startTechnology('Example Cloud', named)).toBe('Example Cloud');
    expect(startTechnology(SECOND, named)).toBe('');
  });

  it('matches a provider list name whatever its capitals, and answers the spelling the pull-down lists', () => {
    expect(startTechnology(FIRST.toLowerCase(), named)).toBe(FIRST);
    expect(startTechnology([THIRD.toUpperCase()], named)).toBe(THIRD);
  });

  it('matches any other name letter for letter', () => {
    expect(startTechnology('example cloud', named)).toBe('');
    expect(startTechnology('Other', named)).toBe('');
    expect(startTechnology(' Example Cloud', named)).toBe('');
  });
});

describe('hasPreference', () => {
  it('is true for a name, and for a list with a name in it', () => {
    expect(hasPreference('Example Cloud')).toBe(true);
    expect(hasPreference([FIRST])).toBe(true);
    expect(hasPreference(['', FIRST])).toBe(true);
  });

  it('is false for nothing to prefer', () => {
    for (const none of [undefined, null, '', '  ', [], [''], [null]]) {
      expect(hasPreference(none), JSON.stringify(none)).toBe(false);
    }
  });
});
