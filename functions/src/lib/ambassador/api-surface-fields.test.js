/**
 * The Ambassador routes' description names every field the check accepts
 * (#2051).
 *
 * `.azure/api-surface.json` describes what each route of the API accepts.
 * The Ambassador entry had fallen behind the check in validate.js by more
 * than thirty fields, because nothing compared the two. This file is that
 * comparison, in both directions:
 *
 *   1. A field the check accepts that the description does not name fails.
 *      Adding a field to a schema in validate.js therefore means adding it to
 *      the description in the same change.
 *   2. A field the description names that the check refuses fails too, so a
 *      removed or renamed field cannot linger in the description.
 *
 * HOW THE DESCRIPTION IS READ. The entry's text is one long paragraph. For
 * each kind of body it holds one sentence that starts "Fields a program body
 * may carry: " (or "an application", "an evidence") and lists the names,
 * separated by commas, up to the full stop. Only that list is compared. The
 * rule written for each field further on is prose for a reader and no test
 * can read it; a reviewer checks that part.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACCEPTED_FIELDS,
  validateApplication,
  validateEvidence,
  validateProgram,
} from './validate.js';

const CONTRACT_PATH = join(import.meta.dirname, '..', '..', '..', '..', '.azure', 'api-surface.json');
const AMBASSADOR_ROUTE = 'CRUD /api/cms/ambassador/*';

const VALIDATORS = {
  program: validateProgram,
  application: validateApplication,
  evidence: validateEvidence,
};
const KINDS = Object.keys(VALIDATORS);

/** The Ambassador entry's description, found by its route wherever the entry sits. */
function ambassadorDescription() {
  const contract = JSON.parse(readFileSync(CONTRACT_PATH, 'utf8'));
  const entries = Object.values(contract.rest).flatMap((section) => section.endpoints ?? []);
  const found = entries.filter((entry) => entry.route === AMBASSADOR_ROUTE);
  expect(found, `entries with the route "${AMBASSADOR_ROUTE}"`).toHaveLength(1);
  return found[0].implementation;
}

/**
 * The names a description lists for one kind of body, or null when it has no
 * sentence for that kind or more than one.
 */
function namesListedFor(kind, description) {
  const sentence = new RegExp(`Fields an? ${kind} body may carry: ([^.]+)\\.`, 'g');
  const matches = [...description.matchAll(sentence)];
  if (matches.length !== 1) return null;
  return matches[0][1].split(',').map((name) => name.trim());
}

describe('how the description is read', () => {
  it('takes the names between the opening words and the full stop', () => {
    const text = 'Before. Fields an example body may carry: one, two,three. After, with, commas.';
    expect(namesListedFor('example', text)).toEqual(['one', 'two', 'three']);
  });

  it('answers null for a kind with no sentence, and for one with two', () => {
    expect(namesListedFor('example', 'Nothing about it here.')).toBeNull();
    const twice = 'Fields an example body may carry: one. Fields an example body may carry: two.';
    expect(namesListedFor('example', twice)).toBeNull();
  });
});

describe('the list the comparison is made against is the check itself', () => {
  it.each(KINDS)('a %s body is refused for a name that is not on its list', (kind) => {
    const refused = VALIDATORS[kind]({ 'made-up-field': 1 }, { partial: true });
    expect(refused.error).toBe(`Unknown ${kind} field(s): made-up-field`);
  });

  it.each(KINDS)('no name on the %s list is refused as unknown', (kind) => {
    expect(ACCEPTED_FIELDS[kind].length).toBeGreaterThan(0);
    for (const name of ACCEPTED_FIELDS[kind]) {
      // The value may be refused by the field's own rule; the name may not.
      const answer = VALIDATORS[kind]({ [name]: null }, { partial: true });
      expect(answer.error ?? '', name).not.toMatch(/^Unknown /);
    }
  });
});

describe('.azure/api-surface.json names every Ambassador field the check accepts', () => {
  it.each(KINDS)('lists the %s fields once each, in one sentence', (kind) => {
    const listed = namesListedFor(kind, ambassadorDescription());
    expect(listed, `one sentence starting "Fields a(n) ${kind} body may carry: "`).not.toBeNull();
    expect(new Set(listed).size, 'a name listed twice').toBe(listed.length);
  });

  it.each(KINDS)('names every field the %s check accepts, and no field it refuses', (kind) => {
    const listed = namesListedFor(kind, ambassadorDescription()) ?? [];
    const accepted = ACCEPTED_FIELDS[kind];
    const notDescribed = accepted.filter((name) => !listed.includes(name));
    const notAccepted = listed.filter((name) => !accepted.includes(name));
    expect(
      notDescribed,
      `validate.js accepts these ${kind} fields, and the description does not name them`
    ).toEqual([]);
    expect(
      notAccepted,
      `the description names these ${kind} fields, and validate.js refuses them`
    ).toEqual([]);
  });
});
