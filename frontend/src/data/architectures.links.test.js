/**
 * Every lab link on an architecture design page goes to a page the site
 * builds (#1613).
 *
 * Since #1613 an address with no pre-built page answers 404, and the 25
 * design pages in `architectures.js` became pre-built pages of their own.
 * Each one links to a browser lab twice: the "Test in Browser Lab" button
 * (`/education/labs/<interactiveLabId>`) and the button of the lab card on
 * its Implementation tab, which opens the same address. A design whose lab is
 * held back (`status: 'coming'` in the lab catalogue) shows no lab card, so it
 * has no link to check (architectureModel.js).
 * Ten of them pointed at `/education/labs/terraform-validate`, a lab id
 * the lab catalogue does not have, so those links led to the not-found page.
 *
 * The list of built pages is `routes()` from the pre-render step, the same
 * list the build writes to disk, read with the content manifest the build
 * uses. The addresses are worked out here the way
 * `ArchitectureDetailTemplate.jsx` works them out.
 */
import { describe, it, expect } from 'vitest';
import manifest from '../../data/content-manifest.json';
import { routes } from '../../scripts/prerender-entry.jsx';
import { architecturesByProvider } from './architectures';
import { labById } from './labs/catalogue';
import { deepDiveSections } from '@/components/templates/architectureModel';

/** The lab a design page links to, from both of its buttons: only a lab that is listed. */
const labLinks = (design) =>
  labById(design.interactiveLabId)?.status === 'available'
    ? [`/education/labs/${design.interactiveLabId}`]
    : [];

describe('architecture design lab links (#1613)', () => {
  const built = new Set(routes(manifest));
  const designs = Object.entries(architecturesByProvider).flatMap(([provider, catalogue]) =>
    Object.entries(catalogue).map(([slug, design]) => ({ id: `${provider}/${slug}`, design }))
  );

  it('reads every design in the catalogue', () => {
    expect(designs.length).toBe(25);
  });

  it('shows a lab card only for a lab the labs pages list', () => {
    for (const { id, design } of designs) {
      expect(deepDiveSections(design).hasLab, id).toBe(labLinks(design).length > 0);
    }
    // Both cases exist, so the rule above is exercised.
    expect(designs.some(({ design }) => labLinks(design).length > 0)).toBe(true);
    expect(designs.some(({ design }) => labLinks(design).length === 0)).toBe(true);
  });

  it('links only to pages the build writes', () => {
    const dead = designs.flatMap(({ id, design }) =>
      labLinks(design)
        .filter((link) => !built.has(link.split(/[?#]/)[0]))
        .map((link) => `${id} -> ${link}`)
    );
    expect(dead).toEqual([]);
  });
});
