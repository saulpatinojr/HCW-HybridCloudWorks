/**
 * page-head.js: a web page's own title and short description, read from its
 * HTML. Nothing here fetches, and nothing here calls a model.
 */
import { loadHtml } from '../html.js';

/** og:title → <title> → fallback. The scraper keeps the full page head for
 * exactly this kind of read (its comment says so). */
export function extractPageTitle(html, fallback = '') {
  if (!html) return fallback;
  const $ = loadHtml(html);
  const og = $('meta[property="og:title"]').attr('content');
  const title = (og || $('title').first().text() || '').trim();
  return title.slice(0, 300) || fallback;
}

export function extractPageDescription(html) {
  if (!html) return '';
  const $ = loadHtml(html);
  const description =
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    '';
  return String(description).trim().slice(0, 500);
}
