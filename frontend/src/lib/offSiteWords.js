/**
 * The words the admin shows when a live page is taken off the site, kept in
 * one file so the Pages that offer Unpublish or Archive say the same thing
 * (#2064).
 *
 * Unpublish is one server action wherever it is pressed: the piece comes off
 * the site and goes back to the Inspected stage, and a piece at that stage is
 * listed on the Review Queue. The sentences used to name the Publish queue
 * and a "preview status", and neither is where the piece goes.
 *
 * The Page's name comes from the menu list (config/adminNav.js) and the
 * stage's name from the status labels (lib/status.js), so a rename in either
 * place reaches these sentences without anyone retyping it.
 */
import { navItemById } from '@/config/adminNav';
import { contentStatusInfo } from '@/lib/status';

const REVIEW_QUEUE = navItemById('review-queue').label;
const INSPECTED = contentStatusInfo('inspected').label;

/** What Unpublish does to the piece itself, on any Page. */
const UNPUBLISH_EFFECT = `This takes it off the live site and moves it back to the ${INSPECTED} stage.`;

/** The Editor list's confirm step. That Page opens the Review Queue afterwards. */
export const UNPUBLISH_FROM_EDITOR = `${UNPUBLISH_EFFECT} You are then taken to the ${REVIEW_QUEUE}, where it can be approved again or rejected.`;

/** The Publish page's confirm step. That Page stays open afterwards. */
export const UNPUBLISH_FROM_PUBLISH = `${UNPUBLISH_EFFECT} You will find it on the ${REVIEW_QUEUE}.`;

/** The hover text on the Editor list's Unpublish button. */
export const UNPUBLISH_HINT = `Unpublish: takes the page off the live site and sends it back to the ${REVIEW_QUEUE}`;

/**
 * The lowest role the server lets take a page off the site, by Unpublish or
 * by Archive, and the line a lower role reads in place of a refusal. One
 * copy, so the Editor list's live rows and Live Pages cannot drift apart.
 */
export const OFF_SITE_ROLE = 'publisher';
export const OFF_SITE_REASON = 'Taking a page off the site needs the publisher role.';
