// @vitest-environment node
/**
 * The home page as the build writes it.
 *
 * The featured designs and tools are the owner's choice, read from the
 * server once the page is open. The build cannot ask the server, so it
 * writes the default list, and the page must be complete with that alone:
 * the build refuses a page with almost no text, and a page whose first
 * drawing in the browser differs from the built one logs an error. This
 * draws the page with the build's own renderer and asks the build's own
 * check.
 */
import { describe, expect, it } from 'vitest';
import { render, routes } from '../../../scripts/prerender-entry.jsx';
import { judgeRender } from '../../../scripts/prerender-html.mjs';
import { DEFAULT_HOME_ITEMS } from '@/components/home/homeFeatured';

describe('the home page as the build writes it', () => {
  it('holds every default design and tool, with nothing left to wait for, and passes the build’s check', async () => {
    expect(routes()).toContain('/');
    const rendered = await render('/', null);
    expect(judgeRender('/', rendered)).toEqual({ ok: true });

    expect(DEFAULT_HOME_ITEMS.designs).toHaveLength(3);
    for (const design of DEFAULT_HOME_ITEMS.designs) {
      expect(rendered.html).toContain(`href="${design.to}"`);
      expect(rendered.html).toContain(design.title.replaceAll('&', '&amp;'));
    }
    expect(DEFAULT_HOME_ITEMS.tools.length).toBeGreaterThan(0);
    for (const tool of DEFAULT_HOME_ITEMS.tools) {
      expect(rendered.html).toContain(`href="${tool.path}"`);
    }
  });
});
