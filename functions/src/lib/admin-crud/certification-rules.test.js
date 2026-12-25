/**
 * A certification's name, exam code and issuer are cleaned when it is saved
 * (cert-values.js cleanCertNames, a step of certification-rules.js). The other save rules are tested
 * in ../admin-crud.test.js.
 */
import { describe, it, expect } from 'vitest';
import { checkNewCertification, validateCertification } from './certification-rules.js';

const ZERO_WIDTH = '\u200B';

describe('a certification save cleans its name, code and issuer', () => {
  it('takes the spaces around a name, a code and an issuer away', () => {
    const { value } = validateCertification({
      name: '  Example Certified Associate ',
      code: ' EX-100 ',
      issuer: ' Example Issuer ',
    });
    expect(value).toMatchObject({ name: 'Example Certified Associate', code: 'EX-100', issuer: 'Example Issuer' });
  });

  it('takes invisible characters out, and leaves the text between them as it is', () => {
    const { value } = validateCertification({
      name: `Example Skills -${ZERO_WIDTH} Proficient`,
      code: `\uFEFFEX-${ZERO_WIDTH}100`,
    });
    expect(value.name).toBe('Example Skills - Proficient');
    expect(value.code).toBe('EX-100');
    // Two spaces inside a name are the owner's to keep or change.
    expect(validateCertification({ name: 'Example  Certified' }).value.name).toBe('Example  Certified');
  });

  it('cleans each name of an issuer stored as a list', () => {
    const { value } = validateCertification({ issuer: [` Example Issuer${ZERO_WIDTH} `, 7] });
    expect(value.issuer).toEqual(['Example Issuer', 7]);
  });

  it('refuses a name that is empty once cleaned, on a new certification and on an edit', () => {
    for (const name of ['   ', ZERO_WIDTH, ` ${ZERO_WIDTH} `]) {
      expect(checkNewCertification({ name }).error, JSON.stringify(name)).toBe('name is required');
      expect(validateCertification({ name }, { id: 'c1', name: 'Kept' }).error).toBe('name is required');
    }
  });

  it('saves a code that is empty once cleaned as no code', () => {
    expect(validateCertification({ code: ` ${ZERO_WIDTH} ` }).value.code).toBeNull();
    expect(validateCertification({ code: '' }).value.code).toBeNull();
    expect(validateCertification({ code: null }).value.code).toBeNull();
  });

  it('leaves a field the body does not send alone', () => {
    const { value } = validateCertification({ code: 'EX-100' }, { id: 'c1', name: 'Kept' });
    expect(value).toEqual({ code: 'EX-100' });
  });
});
