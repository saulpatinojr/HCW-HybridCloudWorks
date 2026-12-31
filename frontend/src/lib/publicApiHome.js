/**
 * The public call behind the home page's featured items. Kept in its own
 * file, like the lab calls, and re-exported by publicApi.js.
 */
import { publicGet } from './publicApiGet';

/**
 * GET public/home/featured — which items the home page features, as the
 * owner chose them on Admin → Platform settings → Content defaults:
 * `{ designs: [{ provider, slug }], tools: [{ id }] }`, an empty list where
 * nothing is chosen. The server answers 200 with empty lists when it cannot
 * read the setting.
 *
 * Returns null when the route itself is missing (404: a server from before
 * the route existed), which the home page treats as "nothing chosen".
 * components/home/homeFeatured.js reads the body defensively.
 *
 * @returns {Promise<object|null>}
 */
export async function fetchHomeFeatured() {
  return publicGet('public/home/featured');
}
