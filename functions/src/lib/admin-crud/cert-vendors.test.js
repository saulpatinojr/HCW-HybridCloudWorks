/**
 * Which vendor a certification's issuer belongs to (cert-vendors.js). The
 * browser's copy of the list is held to this one by
 * frontend/src/lib/certIssuers.test.js.
 */
import { describe, it, expect } from 'vitest';
import { ISSUER_VENDORS, vendorForIssuer } from './cert-vendors.js';

describe('vendorForIssuer', () => {
  it('answers the vendor of an exact name or alias, whatever its capitals and outer spaces', () => {
    expect(vendorForIssuer('Amazon Web Services')).toBe('aws');
    expect(vendorForIssuer('  AWS ')).toBe('aws');
    expect(vendorForIssuer('microsoft')).toBe('azure');
    expect(vendorForIssuer('Google Cloud')).toBe('gcp');
    expect(vendorForIssuer('HashiCorp')).toBe('other');
  });

  it('files a longer name under the vendor it holds as a whole word', () => {
    expect(vendorForIssuer('Amazon Web Services Training and Certification')).toBe('aws');
    expect(vendorForIssuer('Microsoft Azure')).toBe('azure');
    expect(vendorForIssuer('Google Cloud Partners')).toBe('gcp');
    // Part of a word is not the word.
    expect(vendorForIssuer('Awsome Issuer')).toBe('other');
  });

  it('answers other for a name on no list, an empty one and anything that is not text', () => {
    for (const name of ['Example Issuer', '', '   ', null, undefined, 42, ['Amazon Web Services']]) {
      expect(vendorForIssuer(name), JSON.stringify(name)).toBe('other');
    }
  });

  it('lists each issuer once, with a name, aliases and a vendor', () => {
    const names = ISSUER_VENDORS.map((issuer) => issuer.name);
    expect(new Set(names).size).toBe(names.length);
    for (const issuer of ISSUER_VENDORS) {
      expect(issuer.name).toBeTruthy();
      expect(issuer.aliases.length).toBeGreaterThan(0);
      expect(issuer.vendor).toBeTruthy();
    }
  });
});
