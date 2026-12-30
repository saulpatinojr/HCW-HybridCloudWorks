/**
 * The Articles page (`/articles`) as the build prepares it.
 *
 * WHY THE PAGE IS BUILT WITH A LIST. The page reads its articles in the
 * browser, so built ahead of time it would hold only its name and "loading".
 * The build refuses a page with that little on it (a shell, which a search
 * engine reads as an empty page), and it cannot ask the API itself (#175).
 * It does have the content manifest, which names every article page it is
 * about to build. So the page is handed those articles, cut down to what a
 * row shows, and draws them until the browser has read the live list.
 *
 * Plain data and plain functions with no `@/` imports, because the build
 * reads this file in Node (scripts/prerender-routes.mjs).
 */

/** The key the build hands the list under, and the page reads it by. */
export const ARTICLES_BUILT_KEY = 'articles:built';

const BLOG_ROUTE = /^\/([a-z]+)\/blog\/([^/]+)$/;

/** The first of the values that is a string with something in it, or ''. */
const text = (...values) => values.find((value) => typeof value === 'string' && value) ?? '';

/**
 * How much of a summary a built row keeps. A row shows two lines of it
 * (ArticleList clamps the rest), and the build writes each row into the page
 * twice, once as the page and once as the data the browser starts from, so
 * a whole summary of over a thousand characters is weight nobody reads.
 */
export const BUILT_SUMMARY_CHARS = 300;

/** The summary as a built row keeps it: whole when short, else cut at a word, with an ellipsis. */
export function builtSummary(summary, max = BUILT_SUMMARY_CHARS) {
  const clean = String(summary ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/**
 * Whether the build has an article to hand the page. It asks for the rows
 * themselves, so the build lists the page exactly when it can fill it.
 */
export function hasBuiltArticles(manifest) {
  return builtArticleRows(manifest).length > 0;
}

/**
 * One row for each article page the manifest names, in the shape the content
 * API answers, so the page reads a built row exactly as it reads a live one.
 * Only what a row shows is kept: the article's text stays out of the page,
 * and its summary is cut to what two lines can show (`builtSummary`).
 * The cover picture is left out too, so a built row has the drawn cover and
 * the built page asks no other site for a picture; the article's own cover
 * comes with the live list.
 * The provider is the one in the article's address, so a row's link is
 * always a page the build wrote.
 */
export function builtArticleRows(manifest) {
  const rows = [];
  for (const route of manifest?.routes || []) {
    const [, provider, slug] = BLOG_ROUTE.exec(route) || [];
    const entry = slug ? manifest?.data?.[`article:${slug}`] : null;
    const title = text(entry?.title, entry?.Title);
    if (!entry || !title) continue;
    rows.push({
      id: slug,
      slug,
      cloudProvider: provider,
      title,
      summary: builtSummary(text(entry.summary, entry.Summary)),
      publishedAt: text(entry.publishedAt, entry['Published At']),
      category: text(entry.category),
      type: text(entry.type),
    });
  }
  return rows;
}
