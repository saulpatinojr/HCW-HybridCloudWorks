/**
 * Which technologies a program hands to a list opened from one of its
 * applications (#1985): its own, in its own order; its `provider` only when
 * it names none; and none at all for a program that has neither.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDER_OPTIONS } from '@/config/admin';
import { pickerTechnologies } from './programTechnology';

const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS.map((option) => option.value);
const PROGRAM = { id: 'program-example', name: 'Example Program', provider: 'Example Vendor' };

describe('pickerTechnologies', () => {
  it('is the program’s technologies, in the order the program stores them (the tick boxes save the provider list’s own order)', () => {
    expect(pickerTechnologies({ ...PROGRAM, technologies: [THIRD, FIRST] })).toEqual([
      THIRD,
      FIRST,
    ]);
  });

  it('leaves the provider out once the program names a technology', () => {
    const names = pickerTechnologies({ ...PROGRAM, provider: SECOND, technologies: [FIRST] });
    expect(names).toEqual([FIRST]);
  });

  it('is the provider for a program that names no technology: the provider is still tried', () => {
    expect(pickerTechnologies({ ...PROGRAM, technologies: [] })).toEqual(['Example Vendor']);
  });

  it('reads a program with no such field (one from an older server) as naming none', () => {
    expect(pickerTechnologies(PROGRAM)).toEqual(['Example Vendor']);
    for (const technologies of [null, undefined, 'Azure', 7]) {
      expect(pickerTechnologies({ ...PROGRAM, technologies })).toEqual(['Example Vendor']);
    }
  });

  it('is empty for a program with no technologies and no provider, and for no program', () => {
    expect(pickerTechnologies({ ...PROGRAM, provider: '', technologies: [] })).toEqual([]);
    expect(pickerTechnologies({ id: 'program-example' })).toEqual([]);
    expect(pickerTechnologies(null)).toEqual([]);
    expect(pickerTechnologies(undefined)).toEqual([]);
  });

  it('passes over an entry that is not a name', () => {
    expect(pickerTechnologies({ ...PROGRAM, technologies: ['', FIRST, null, '  ', 7] })).toEqual([
      FIRST,
    ]);
    // A list with nothing usable in it names none, so the provider is used.
    expect(pickerTechnologies({ ...PROGRAM, technologies: ['', null] })).toEqual([
      'Example Vendor',
    ]);
  });
});
