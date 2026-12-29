/**
 * The server reads each certification's own page for a retirement date from a
 * list of its own (functions/src/lib/cert-retirements/pages.js). This holds
 * that list to the Learn catalogues: a certification added to a Learn page
 * and not to the list would never be checked, and nobody would notice.
 *
 * Azure is not held to it: Microsoft's one page covers every certification.
 */
import { describe, expect, it } from 'vitest';
import { CERT_PAGES } from '../../../functions/src/lib/cert-retirements/pages';
import { CATALOGUES } from '@/data/catalogues';
import { RETIREMENT_SOURCES } from './certRetirements';

/** Not an exam: a certificate for finishing a LinkedIn Learning course. */
const NO_EXAM = ['Docker Foundations'];
const isOpen = ({ status, expiryDate, statusReadDate }) =>
  status !== 'retired' || Boolean(expiryDate && statusReadDate && statusReadDate <= expiryDate);

const PROVIDERS = Object.keys(CATALOGUES).filter((provider) => provider !== 'azure');

describe('the pages the server reads', () => {
  it('has the same providers as the Learn pages, each with its words', () => {
    expect(Object.keys(CERT_PAGES).sort()).toEqual(Object.keys(CATALOGUES).sort());
    expect(Object.keys(RETIREMENT_SOURCES).sort()).toEqual(Object.keys(CATALOGUES).sort());
  });

  it.each(PROVIDERS)('covers every %s certification that can still be taken', (provider) => {
    const read = CERT_PAGES[provider];
    const urls = new Set(read.map(({ url }) => url));
    const codes = new Set(read.map(({ code }) => code));
    const missing = CATALOGUES[provider].certifications
      .filter((cert) => isOpen(cert) && !NO_EXAM.includes(cert.code))
      .filter((cert) => !codes.has(cert.code) && !urls.has(cert.learnUrl))
      .map(({ code }) => code);
    expect(missing, 'add these to functions/src/lib/cert-retirements/pages.js').toEqual([]);
  });

  it.each(PROVIDERS)('reads no %s page the catalogue does not know', (provider) => {
    const known = new Set(CATALOGUES[provider].certifications.map(({ code }) => code));
    expect(
      CERT_PAGES[provider].filter(({ code }) => !known.has(code)).map(({ code }) => code)
    ).toEqual([]);
  });
});
