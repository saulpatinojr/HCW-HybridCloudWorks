/**
 * The technologies a record can name (#1985): the list and its rules are
 * written once, in lib/technologies.js, and the talk form and the program
 * form both use them. The list rules themselves (clean, toggle, same) are
 * tested where they were written first, in
 * components/admin/speaking-events/eventModel.test.js, through the names the
 * talk hub hands on; this file holds the two to one another and tests the
 * part a save sends.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDER_OPTIONS } from '@/config/admin';
import * as talkModel from '@/components/admin/speaking-events/eventModel';
import {
  TECHNOLOGY_OPTIONS,
  chosenTechnologyOptions,
  cleanTechnologies,
  sameTechnologies,
  technologiesChange,
  toggleTechnology,
} from './technologies';

const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS.map((option) => option.value);

describe('the shared list', () => {
  it('is the provider list itself, not a copy', () => {
    expect(TECHNOLOGY_OPTIONS).toBe(PROVIDER_OPTIONS);
  });

  it('is what the talk hub hands on under its own names: one list, one set of rules', () => {
    expect(talkModel.TECHNOLOGY_OPTIONS).toBe(TECHNOLOGY_OPTIONS);
    expect(talkModel.cleanTechnologies).toBe(cleanTechnologies);
    expect(talkModel.sameTechnologies).toBe(sameTechnologies);
    expect(talkModel.toggleTechnology).toBe(toggleTechnology);
  });
});

describe('technologiesChange: the part of a save that names technologies', () => {
  it('sends nothing when the list is the one the record was opened with', () => {
    expect(technologiesChange({ technologies: [FIRST] }, { technologies: [FIRST] })).toEqual({});
    // The same names in another order are the same list.
    expect(
      technologiesChange({ technologies: [SECOND, FIRST] }, { technologies: [FIRST, SECOND] })
    ).toEqual({});
  });

  it('has no `technologies` key at all when nothing changed, not a key with no value', () => {
    const change = technologiesChange({ technologies: [] }, { technologies: [] });
    expect(Object.keys(change)).toEqual([]);
  });

  it('sends the whole list, in the list’s own order, when a box was ticked or unticked', () => {
    expect(technologiesChange({ technologies: [THIRD, FIRST] }, { technologies: [FIRST] })).toEqual(
      { technologies: [FIRST, THIRD] }
    );
    expect(
      technologiesChange({ technologies: [FIRST] }, { technologies: [FIRST, SECOND] })
    ).toEqual({ technologies: [FIRST] });
  });

  it('sends an empty list when the last box of a record that had some was unticked', () => {
    expect(technologiesChange({ technologies: [] }, { technologies: [FIRST] })).toEqual({
      technologies: [],
    });
  });

  it('reads a record with no such field as opened with none', () => {
    for (const opened of [undefined, null, {}, { technologies: null }, { technologies: 'Azure' }]) {
      expect(technologiesChange({ technologies: [] }, opened), JSON.stringify(opened)).toEqual({});
      expect(technologiesChange({ technologies: [FIRST] }, opened)).toEqual({
        technologies: [FIRST],
      });
    }
  });

  it('never sends a name that is not on the list', () => {
    expect(
      technologiesChange({ technologies: [FIRST, 'Example Cloud'] }, { technologies: [] })
    ).toEqual({ technologies: [FIRST] });
    // A form that holds only such a name holds none, so nothing changed.
    expect(technologiesChange({ technologies: ['Example Cloud'] }, { technologies: [] })).toEqual(
      {}
    );
  });
});

describe('chosenTechnologyOptions (#1967)', () => {
  it('gives the chosen entries with the form’s labels, in the list’s order', () => {
    expect(chosenTechnologyOptions(['Terraform', 'Aws', 'Aws', 'Nope'])).toEqual([
      { value: 'Aws', label: 'AWS' },
      { value: 'Terraform', label: 'Terraform' },
    ]);
    expect(chosenTechnologyOptions(undefined)).toEqual([]);
  });
});
