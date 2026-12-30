// @vitest-environment node
/**
 * The Frameworks page as the build writes it. The build refuses a page with
 * almost no text (a shell), and a page that fails there stops the whole
 * build, so this draws the page with the build's own renderer and asks the
 * build's own check, as indexPages.prerender.test.js does.
 */
import { describe, expect, it } from 'vitest';
import { render, routes } from '../../../scripts/prerender-entry.jsx';
import { judgeRender } from '../../../scripts/prerender-html.mjs';
import { seedFor } from '../../../scripts/prerender-routes.mjs';
import { WELL_ARCHITECTED } from '@/config/wellArchitectedPillars';

const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('the Frameworks page as the build writes it', () => {
  it('is on the build’s list, with or without a content manifest', () => {
    expect(routes()).toContain('/frameworks');
    expect(routes({ routes: [], data: {} })).toContain('/frameworks');
    // It reads the pillar file, not the server, so it needs no seed.
    expect(seedFor({ routes: [], data: {} }, '/frameworks', null)).toBeNull();
  });

  it('is built with every vendor’s pillars, sources and dates, and passes the build’s check', async () => {
    const rendered = await render('/frameworks', null);
    expect(judgeRender('/frameworks', rendered)).toEqual({ ok: true });
    const text = textOf(rendered.html);
    for (const set of Object.values(WELL_ARCHITECTED)) {
      expect(text).toContain(set.frameworkName);
      expect(rendered.html).toContain(`href="${set.sourceUrl}"`);
      expect(rendered.html).toContain(`dateTime="${set.checkedOn}"`);
      for (const pillar of set.pillars) {
        expect(text).toContain(pillar.label);
        expect(rendered.html).toContain(`href="${pillar.docUrl}"`);
      }
    }
  });
});
