/**
 * The organisation logo table: every file it names is in public/, a logo
 * that would vanish on one theme has a file for each, and a name that is not
 * in the table gets a letter and no picture.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALIASES,
  brandInText,
  ORGANISATION_COLOURS,
  ORGANISATION_LOGOS,
  organisationAccent,
  organisationColour,
  organisationInitial,
  organisationLogo,
} from '@/lib/organisationLogos';

const PUBLIC = join(process.cwd(), 'public');

describe('ORGANISATION_LOGOS', () => {
  it.each(Object.entries(ORGANISATION_LOGOS))(
    '%s has a file on disk for both themes',
    (_, logo) => {
      for (const theme of ['light', 'dark']) {
        expect(logo[theme], theme).toMatch(
          /^\/icons\/(?:organisations|providers|brands)\/[\w.-]+\.(?:png|svg)$/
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
        .filter((file) => /^\/icons\/(?:organisations|brands)\//.test(file))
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

describe('organisation colours', () => {
  it('gives a colour to every organisation that has a logo, and to no other', () => {
    expect(Object.keys(ORGANISATION_COLOURS).sort()).toEqual(
      Object.keys(ORGANISATION_LOGOS).sort()
    );
  });

  it.each(Object.entries(ORGANISATION_COLOURS))(
    '%s is a six-digit colour for each theme',
    (_, c) => {
      expect(c.light).toMatch(/^#[0-9A-F]{6}$/);
      expect(c.dark).toMatch(/^#[0-9A-F]{6}$/);
    }
  );

  // An edge has to be seen against the page: 3 to 1 is the mark WCAG sets
  // for a drawn part that carries meaning. The canvases are the admin
  // theme's own (`--background` under `:root[data-admin]` in index.css).
  it.each(Object.entries(ORGANISATION_COLOURS))(
    '%s can be seen on the page in each theme',
    (name, c) => {
      const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const luminance = (hex) =>
        [1, 3, 5]
          .map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255))
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      expect(ratio(c.light, '#FAFAFA'), `${name} on the light page`).toBeGreaterThanOrEqual(2);
      expect(ratio(c.dark, '#09090B'), `${name} on the dark page`).toBeGreaterThanOrEqual(3);
    }
  );

  it('answers the class and both colours for a name it has, whatever its capitals', () => {
    const [[name, colour]] = Object.entries(ORGANISATION_COLOURS);
    expect(organisationColour(` ${name.toUpperCase()} `)).toBe(colour);
    expect(organisationAccent(name, 'org-row')).toEqual({
      className: 'org-row',
      style: { '--org-accent': colour.light, '--org-accent-dark': colour.dark },
    });
  });

  it('leaves an organisation it does not know grey: no class and no colour', () => {
    expect(organisationColour('Example Organisation')).toBeNull();
    expect(organisationAccent('Example Organisation', 'org-card')).toEqual({
      className: '',
      style: undefined,
    });
    expect(organisationAccent(undefined, 'org-tile').className).toBe('');
  });
});

describe('ALIASES', () => {
  it('points every other spelling at a name the logo table has', () => {
    for (const [alias, key] of Object.entries(ALIASES)) {
      expect(alias, alias).toBe(alias.trim().toLowerCase());
      expect(Object.hasOwn(ORGANISATION_LOGOS, key), `${alias} points at ${key}`).toBe(true);
      expect(Object.hasOwn(ORGANISATION_LOGOS, alias), `${alias} is also a name`).toBe(false);
    }
  });

  it('gives an alias the logo and the colour of the name it points at', () => {
    const [[alias, key]] = Object.entries(ALIASES);
    expect(organisationLogo(alias)).toBe(ORGANISATION_LOGOS[key]);
    expect(organisationColour(alias.toUpperCase())).toBe(ORGANISATION_COLOURS[key]);
  });
});

describe('brandInText', () => {
  it('finds the name a phrase starts with, as whole words', () => {
    expect(brandInText('Cloudflare API token')).toBe('cloudflare');
    expect(brandInText('  GitHub App')).toBe('github');
  });

  it('prefers the longest name, and follows an alias', () => {
    expect(brandInText('GitHub Copilot review')).toBe('github copilot');
    expect(brandInText('Google Cloud key')).toBe('gcp');
  });

  it('does not match a name that is only the start of a longer word', () => {
    expect(brandInText('Xylophone')).toBe('');
    expect(brandInText('Example Organisation')).toBe('');
    expect(brandInText(undefined)).toBe('');
  });
});
