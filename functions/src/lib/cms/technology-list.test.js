/**
 * The shared rules for a record's `technologies` (#1985): the check a save
 * goes through (technology-list.js) and how a stored list is read back
 * (stored-technologies.js). A talk's save and a program's save are tested
 * through their own validators, in admin-identity.test.js and
 * ambassador/program-technologies.test.js; this file pins the shared parts
 * on their own. Names come from the provider list itself.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { STORED_PROVIDER_VALUES } from './content-update-validation.js';
import { namedTechnologies } from './stored-technologies.js';
import { TECHNOLOGIES_MAX, TECHNOLOGY_MAX_CHARS, checkTechnologies } from './technology-list.js';
import {
  SPEAKER_EVENT_TECHNOLOGIES_MAX,
  SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS,
} from '../admin-identity/speaker-event-technologies.js';

const ALL = Object.values(STORED_PROVIDER_VALUES);
const [FIRST, SECOND] = ALL;

describe('checkTechnologies', () => {
  it('answers every name on the list, each once, as stored, in the order sent', () => {
    expect(checkTechnologies(ALL)).toEqual({ value: ALL });
    expect(checkTechnologies([SECOND, FIRST.toUpperCase(), SECOND])).toEqual({
      value: [SECOND, FIRST],
    });
    expect(checkTechnologies([])).toEqual({ value: [] });
  });

  it('refuses a name off the list, an entry that is too long, and anything that is not a list', () => {
    const offList = /^technologies must each be one of: /;
    expect(checkTechnologies(['Example Cloud']).error).toMatch(offList);
    // Padding is not a way in: within the limit it is still the name.
    const padded = FIRST.padEnd(TECHNOLOGY_MAX_CHARS, ' ');
    expect(checkTechnologies([padded])).toEqual({ value: [FIRST] });
    expect(checkTechnologies([`${padded} `]).error).toMatch(offList);
    expect(checkTechnologies(FIRST).error).toBe('technologies must be a list');
    expect(checkTechnologies(null).error).toBe('technologies must be a list');
  });

  it('refuses more entries than the limit, which is one number under the talk’s names too', () => {
    const tooMany = Array.from({ length: TECHNOLOGIES_MAX + 1 }, () => FIRST);
    expect(checkTechnologies(tooMany).error).toBe(
      `technologies takes at most ${TECHNOLOGIES_MAX} entries`
    );
    expect(SPEAKER_EVENT_TECHNOLOGIES_MAX).toBe(TECHNOLOGIES_MAX);
    expect(SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS).toBe(TECHNOLOGY_MAX_CHARS);
  });
});

describe('namedTechnologies', () => {
  it('reads the stored list: text only, trimmed, each once, in the stored order', () => {
    expect(namedTechnologies({ technologies: [` ${SECOND} `, FIRST, SECOND, '', 7] })).toEqual([
      SECOND,
      FIRST,
    ]);
  });

  it('reads a record without the field, or with something that is not a list, as none', () => {
    for (const doc of [{}, null, undefined, { technologies: FIRST }, { technologies: null }]) {
      expect(namedTechnologies(doc), JSON.stringify(doc)).toEqual([]);
    }
  });

  it('lives in a file that imports nothing, so tests on the website side can load its callers', () => {
    const source = readFileSync(new URL('./stored-technologies.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\bfrom\s+['"]/);
    // The two other ways a file can load another one.
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });
});
