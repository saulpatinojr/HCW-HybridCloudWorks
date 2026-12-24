/**
 * The organisation logo table: every file it names is in public/, a logo
 * that would vanish on one theme has a file for each, and a name that is not
 * in the table gets a letter and no picture.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ORGANISATION_LOGOS, organisationInitial, organisationLogo } from '@/lib/organisationLogos';

const PUBLIC = join(process.cwd(), 'public');

describe('ORGANISATION_LOGOS', () => {
  it.each(Object.entries(ORGANISATION_LOGOS))(
    '%s has a file on disk for both themes',
    (_, logo) => {
      for (const theme of ['light', 'dark']) {
        expect(logo[theme], theme).toMatch(
          /^\/icons\/(?:organisations|providers)\/[\w.-]+\.(?:png|svg)$/
        );
        expect(existsSync(join(PUBLIC, logo[theme])), `${logo[theme]} is not in public/`).toBe(
          true
        );
      }
    }
  );

  it('keys every entry by a lower-case name, which is how a name is looked up', () => {
    for (const key of Object.keys(ORGANISATION_LOGOS)) expect(key).toBe(key.trim().toLowerCase());
  });

  it('every file of its own names where it came from, first thing in the file', () => {
    const own = new Set(
      Object.values(ORGANISATION_LOGOS)
        .flatMap((logo) => [logo.light, logo.dark])
        .filter((file) => file.startsWith('/icons/organisations/'))
    );
    expect(own.size).toBeGreaterThan(0);
    for (const file of own) {
      const svg = readFileSync(join(PUBLIC, file), 'utf8');
      expect(svg.startsWith('<!--'), file).toBe(true);
      expect(svg.slice(0, svg.indexOf('-->')), file).toMatch(/trademark/);
    }
  });

  it('a mark that is near black on a light surface has another file for a dark one', () => {
    for (const [name, logo] of Object.entries(ORGANISATION_LOGOS)) {
      if (!logo.light.endsWith('.svg')) continue;
      const svg = readFileSync(join(PUBLIC, logo.light), 'utf8');
      const fills = [...svg.matchAll(/fill="#([0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
      const dark = (hex) => [0, 2, 4].every((i) => parseInt(hex.slice(i, i + 2), 16) < 0x30);
      if (fills.length > 0 && fills.every(dark)) {
        expect(logo.dark, `${name} is near black and needs a file for the dark theme`).not.toBe(
          logo.light
        );
      }
    }
  });
});

describe('organisationLogo', () => {
  it('finds a name whatever its capitals and the spaces round it', () => {
    const [[name, logo]] = Object.entries(ORGANISATION_LOGOS);
    expect(organisationLogo(name)).toBe(logo);
    expect(organisationLogo(`  ${name.toUpperCase()} `)).toBe(logo);
  });

  it('answers null for a name it does not have, and for what is not a name', () => {
    expect(organisationLogo('Example Organisation')).toBeNull();
    expect(organisationLogo('')).toBeNull();
    expect(organisationLogo(undefined)).toBeNull();
    expect(organisationLogo('constructor')).toBeNull();
  });
});

describe('organisationInitial', () => {
  it('is the first letter of the name, as a capital', () => {
    expect(organisationInitial('  example organisation')).toBe('E');
  });

  it('is empty when there is no name', () => {
    expect(organisationInitial('   ')).toBe('');
    expect(organisationInitial(null)).toBe('');
  });
});
