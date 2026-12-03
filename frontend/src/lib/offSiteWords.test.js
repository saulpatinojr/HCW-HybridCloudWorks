/**
 * The words shown before a live page is taken off the site (#2064).
 *
 * Unpublish sends a piece back to the Inspected stage, and a piece at that
 * stage is listed on the Review Queue. The sentences used to say "the Publish
 * queue" and "preview status". These tests hold the exact sentences, and hold
 * that the Page's name and the stage's name are the ones the menu and the
 * status labels use.
 */
import { describe, expect, it } from 'vitest';
import { navItemById } from '@/config/adminNav';
import { contentStatusInfo } from '@/lib/status';
import {
  OFF_SITE_REASON,
  OFF_SITE_ROLE,
  UNPUBLISH_FROM_EDITOR,
  UNPUBLISH_FROM_PUBLISH,
  UNPUBLISH_HINT,
} from './offSiteWords';

describe('the words for taking a page off the site', () => {
  it('says on the Editor list that the piece goes back to Inspected and the Review Queue opens', () => {
    expect(UNPUBLISH_FROM_EDITOR).toBe(
      'This takes it off the live site and moves it back to the Inspected stage. You are then taken to the Review Queue, where it can be sent to Publish again or rejected. A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages.'
    );
  });

  it('says on the Publish page that the piece goes back to Inspected and where to find it', () => {
    expect(UNPUBLISH_FROM_PUBLISH).toBe(
      'This takes it off the live site and moves it back to the Inspected stage. You will find it on the Review Queue. A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages.'
    );
  });

  it('says the same place in the hover text of the Unpublish button', () => {
    expect(UNPUBLISH_HINT).toBe(
      'Unpublish: takes the page off the live site and sends it back to the Review Queue'
    );
  });

  it('reads the Page name from the menu list and the stage name from the status labels', () => {
    const page = navItemById('review-queue').label;
    const stage = contentStatusInfo('inspected').label;
    for (const sentence of [UNPUBLISH_FROM_EDITOR, UNPUBLISH_FROM_PUBLISH]) {
      expect(sentence).toContain(page);
      expect(sentence).toContain(`the ${stage} stage`);
    }
    expect(UNPUBLISH_HINT).toContain(page);
  });

  it('names the Review Queue card’s own action, Send to Publish, with the Publish page’s name from the menu list', () => {
    expect(UNPUBLISH_FROM_EDITOR).toContain(
      `sent to ${navItemById('publish').label} again or rejected`
    );
    expect(UNPUBLISH_FROM_EDITOR).not.toMatch(/approved again/);
  });

  it('says on both Pages that a saved copy of the page stays readable until the next rebuild', () => {
    const saved =
      'A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages.';
    expect(UNPUBLISH_FROM_EDITOR.endsWith(saved)).toBe(true);
    expect(UNPUBLISH_FROM_PUBLISH.endsWith(saved)).toBe(true);
  });

  it('no longer names the Publish queue or a preview status', () => {
    for (const sentence of [UNPUBLISH_FROM_EDITOR, UNPUBLISH_FROM_PUBLISH, UNPUBLISH_HINT]) {
      expect(sentence).not.toMatch(/publish queue/i);
      expect(sentence).not.toMatch(/preview/i);
    }
  });

  it('asks for the publisher role, with the line Live Pages shows', () => {
    expect(OFF_SITE_ROLE).toBe('publisher');
    expect(OFF_SITE_REASON).toBe('Taking a page off the site needs the publisher role.');
  });
});
