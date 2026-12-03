/**
 * A program's technologies in the Settings editor's form (#1985). What must
 * hold: a stored list is read into the form, and a program with no such
 * field reads as none; a save names `technologies` only when the boxes were
 * changed, so an untouched save is the request it always was (a server from
 * before the field refuses a save that names it); a changed list is sent
 * whole; and unticking every box sends an empty list.
 *
 * The rest of the form is tested in ambassadorModel.test.js.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDER_OPTIONS } from '@/config/admin';
import { toggleTechnology } from '@/lib/technologies';
import { EMPTY_PROGRAM_FORM, programForm, programPayload } from './programFormModel';

const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS.map((option) => option.value);

/** A stored program, as the programs route answers one. */
const stored = (extra = {}) => ({
  id: 'program-example',
  name: 'Example Program',
  provider: 'Example Vendor',
  category: 'community-expert',
  ...extra,
});

/** What a save of `program` sends after `change` was made to its form. */
function saved(program, change = (form) => form) {
  return programPayload(change(programForm(program)), program).value;
}

describe('a program’s technologies in the form', () => {
  it('starts a new program with none', () => {
    expect(EMPTY_PROGRAM_FORM.technologies).toEqual([]);
    expect(programForm(null).technologies).toEqual([]);
  });

  it('reads the stored list, in the provider list’s own order', () => {
    expect(programForm(stored({ technologies: [THIRD, FIRST] })).technologies).toEqual([
      FIRST,
      THIRD,
    ]);
  });

  it('reads a program with no such field (one from an older server) as none', () => {
    expect(programForm(stored()).technologies).toEqual([]);
    for (const technologies of [null, undefined, 'Azure', 7, {}]) {
      expect(programForm(stored({ technologies })).technologies).toEqual([]);
    }
  });

  it('leaves out a stored name that is not on the provider list', () => {
    expect(programForm(stored({ technologies: ['Example Cloud', SECOND] })).technologies).toEqual([
      SECOND,
    ]);
  });
});

describe('what a save sends about technologies', () => {
  it('sends no `technologies` key when the boxes were not touched', () => {
    for (const program of [
      stored(),
      stored({ technologies: [] }),
      stored({ technologies: [FIRST, THIRD] }),
      // Stored in another order than the boxes are drawn: still not a change.
      stored({ technologies: [THIRD, FIRST] }),
    ]) {
      expect(Object.keys(saved(program)), JSON.stringify(program.technologies)).not.toContain(
        'technologies'
      );
    }
  });

  it('sends exactly the request it sent before the field existed when the boxes were not touched', () => {
    const program = stored({ technologies: [FIRST] });
    // The same program as a server from before the field answers it.
    const { technologies: _dropped, ...older } = program;
    expect(saved(program)).toEqual(saved(older));
    expect(saved(program, (form) => ({ ...form, name: 'Example Program Renamed' }))).toEqual({
      ...saved(older),
      name: 'Example Program Renamed',
    });
  });

  it('sends the whole list when a box was ticked', () => {
    const program = stored({ technologies: [FIRST] });
    const payload = saved(program, (form) => ({
      ...form,
      technologies: toggleTechnology(form.technologies, THIRD, true),
    }));
    expect(payload.technologies).toEqual([FIRST, THIRD]);
  });

  it('sends the list for a program that had no such field, once a box is ticked', () => {
    const payload = saved(stored(), (form) => ({ ...form, technologies: [SECOND] }));
    expect(payload.technologies).toEqual([SECOND]);
  });

  it('sends an empty list when the last box was unticked', () => {
    const program = stored({ technologies: [FIRST] });
    const payload = saved(program, (form) => ({
      ...form,
      technologies: toggleTechnology(form.technologies, FIRST, false),
    }));
    expect(payload).toHaveProperty('technologies', []);
  });

  it('sends nothing again once a ticked box is unticked back to how the program was opened', () => {
    const program = stored({ technologies: [FIRST] });
    const payload = saved(program, (form) => {
      const ticked = toggleTechnology(form.technologies, SECOND, true);
      return { ...form, technologies: toggleTechnology(ticked, SECOND, false) };
    });
    expect(Object.keys(payload)).not.toContain('technologies');
  });

  it('sends the list for a new program only when a box is ticked', () => {
    const blank = { ...programForm(null), name: 'Example Program' };
    expect(Object.keys(programPayload(blank, null).value)).not.toContain('technologies');
    // The editor's second argument is left out for a new program in older callers.
    expect(Object.keys(programPayload(blank).value)).not.toContain('technologies');
    expect(programPayload({ ...blank, technologies: [THIRD] }, null).value.technologies).toEqual([
      THIRD,
    ]);
  });

  it('still names the first problem with the form, whatever the boxes say', () => {
    const form = { ...programForm(stored()), name: ' ', technologies: [FIRST] };
    expect(programPayload(form, stored()).error).toMatch(/name/i);
  });
});
