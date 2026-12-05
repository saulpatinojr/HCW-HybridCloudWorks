/**
 * `hiddenScrollAreasIn` (axe-admin-page.mjs) finds the boxes that scroll on
 * their own and still hide part of their content, which the checker cannot
 * reach (#2041). It runs inside the browser through Playwright's
 * `evaluate`; here a stand-in `page` hands it a jsdom element instead.
 * jsdom draws nothing, so each box's sizes are set by hand.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from 'vitest';
import { hiddenScrollAreasIn } from './axe-admin-page.mjs';

/** A stand-in for Playwright's page: `locator(sel).first().evaluate(fn, arg)`. */
const fakePage = () => ({
  locator: (selector) => ({
    first: () => ({
      evaluate: async (fn, arg) => fn(document.querySelector(selector), arg),
    }),
  }),
});

/** A box with the given overflow styles and sizes (scroll sizes larger means content is hidden). */
function box({ id, className = '', style = '', sizes = {} }) {
  const el = document.createElement('div');
  el.id = id;
  if (className) el.setAttribute('class', className);
  el.setAttribute('style', style);
  const { scrollHeight = 0, clientHeight = 0, scrollWidth = 0, clientWidth = 0 } = sizes;
  for (const [name, value] of Object.entries({
    scrollHeight,
    clientHeight,
    scrollWidth,
    clientWidth,
  })) {
    Object.defineProperty(el, name, { value, configurable: true });
  }
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('hiddenScrollAreasIn', () => {
  it('names a box that scrolls down and one that scrolls across, and nothing else', async () => {
    const root = box({
      id: 'root',
      style: 'overflow-y: auto',
      sizes: { scrollHeight: 900, clientHeight: 400 },
    });
    root.append(
      box({
        id: 'down',
        className: 'list',
        style: 'overflow-y: auto',
        sizes: { scrollHeight: 300, clientHeight: 100 },
      }),
      box({
        id: 'across',
        className: 'code',
        style: 'overflow-x: scroll',
        sizes: { scrollWidth: 800, clientWidth: 300 },
      }),
      // Room for everything: nothing hidden.
      box({
        id: 'fits',
        style: 'overflow-y: auto',
        sizes: { scrollHeight: 100, clientHeight: 100 },
      }),
      // One pixel over is rounding, not hidden content.
      box({
        id: 'rounding',
        style: 'overflow-y: auto',
        sizes: { scrollHeight: 101, clientHeight: 100 },
      }),
      // Bigger than its box but cut off, not scrolling: the checker reads it anyway.
      box({
        id: 'clipped',
        style: 'overflow: hidden',
        sizes: { scrollHeight: 500, clientHeight: 100 },
      }),
      // Not a scrolling box at all.
      box({ id: 'plain', sizes: { scrollHeight: 500, clientHeight: 100 } })
    );
    document.body.append(root);

    expect(await hiddenScrollAreasIn(fakePage(), '#root')).toEqual([
      '<div class="list">',
      '<div class="code">',
    ]);
  });

  it('looks at the root itself only when asked', async () => {
    document.body.append(
      box({
        id: 'root',
        className: 'main',
        style: 'overflow-y: auto',
        sizes: { scrollHeight: 900, clientHeight: 400 },
      })
    );
    expect(await hiddenScrollAreasIn(fakePage(), '#root')).toEqual([]);
    expect(await hiddenScrollAreasIn(fakePage(), '#root', true)).toEqual(['<div class="main">']);
  });

  it('keeps a long class list short', async () => {
    const root = box({ id: 'root' });
    root.append(
      box({
        id: 'long',
        className: 'a'.repeat(100),
        style: 'overflow-y: auto',
        sizes: { scrollHeight: 300, clientHeight: 100 },
      })
    );
    document.body.append(root);
    expect(await hiddenScrollAreasIn(fakePage(), '#root')).toEqual([
      `<div class="${'a'.repeat(60)}">`,
    ]);
  });
});
