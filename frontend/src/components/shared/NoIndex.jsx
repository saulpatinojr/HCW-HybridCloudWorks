import React from 'react';
import { Helmet } from 'react-helmet-async';

/**
 * Asks search engines to leave this page out of their results, by adding the
 * "do not index" tag to the page's head (the part of a page that holds its
 * title and settings, not its visible content).
 *
 * Use it on a page a visitor may open but that is not worth finding in a
 * search: a placeholder, a form, or a list that has nothing in it yet. A page
 * that always carries it is also named in `NOT_IN_SITEMAP`
 * (scripts/prerender-routes.mjs), so the sitemap never offers a page that
 * says not to index it.
 */
export default function NoIndex() {
  return (
    <Helmet>
      <meta name="robots" content="noindex" />
    </Helmet>
  );
}
