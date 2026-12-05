/**
 * The words the admin shows when a live page is taken off the site, kept in
 * one file so the Pages that offer Unpublish or Archive say the same thing
 * (#2064).
 *
 * Unpublish is one server action wherever it is pressed: the piece comes off
 * the site and goes back to the Inspected stage, and a piece at that stage is
 * listed on the Review Queue, where its card offers Send to Publish and
 * Reject. The sentences used to name the Publish queue
 * and a "preview status", and neither is where the piece goes.
 *
 * The Page's name comes from the menu list (config/adminNav.js) and the
 * stage's name from the status labels (lib/status.js), so a rename in either
 * place reaches these sentences without anyone retyping it.
 */
import { navItemById } from '@/config/adminNav';
import { contentStatusInfo } from '@/lib/status';

const REVIEW_QUEUE = navItemById('review-queue').label;
const PUBLISH = navItemById('publish').label;
const INSPECTED = contentStatusInfo('inspected').label;

/** What Unpublish does to the piece itself, on any Page. */
const UNPUBLISH_EFFECT = `This takes it off the live site and moves it back to the ${INSPECTED} stage.`;

/**
 * What Unpublish does not do at once. The site also keeps a saved copy of
 * each published page (plain HTML, made when the website is built) and a
 * line for it in the sitemap, the list of pages given to search engines.
 * Both are made from a list of published pages that is refreshed once a day
 * (publish-content-manifest.yml), and the website is rebuilt from it. Until
 * then a search engine, a link preview or a reader without JavaScript can
 * still get the saved copy. No time is promised here, because the refresh
 * can fail or wait. The owner chose to keep it that way (#2064, item 20)
 * rather than have the server start a rebuild: a hand run of that workflow
 * clears the copy in minutes when it matters.
 */
const SAVED_COPY =
  'A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages. To clear it sooner, run the Publish Content Manifest workflow in GitHub Actions; the site is rebuilt within about ten minutes.';

/** The Editor list's confirm step. That Page opens the Review Queue afterwards. */
export const UNPUBLISH_FROM_EDITOR = `${UNPUBLISH_EFFECT} You are then taken to the ${REVIEW_QUEUE}, where it can be sent to ${PUBLISH} again or rejected. ${SAVED_COPY}`;

/** The hover text on the Editor list's Unpublish button. */
export const UNPUBLISH_HINT = `Unpublish: takes the page off the live site and sends it back to the ${REVIEW_QUEUE}`;

/**
 * The lowest role the server lets take a page off the site, by Unpublish or
 * by Archive, and the line a lower role reads in place of a refusal. One
 * copy, so the Editor list's live rows and Live Pages cannot drift apart.
 */
export const OFF_SITE_ROLE = 'publisher';
export const OFF_SITE_REASON = 'Taking a page off the site needs the publisher role.';
