/**
 * The address a stored file's row may link to (#2061), or undefined when it
 * may not. The server keeps a file's `url` only when it is a web address
 * (http or https) or a path on this site, the rule a badge has
 * (functions/src/lib/ambassador/fields.js isLinkOrSitePath). This is the
 * same rule on the page, so an entry saved before the server checked it
 * draws its name with no link, never an odd relative link or an address
 * the browser would hand to another app.
 *
 * `safeUrl` runs first, as on the evidence card; it allows `mailto:` and
 * any relative reference, so the narrower rule is applied after it.
 */
import { safeUrl } from '@/lib/safeUrl';

const WEB_ADDRESS = /^https?:\/\//i;

export function storedFileHref(url) {
  const safe = safeUrl(url);
  if (!safe) return undefined;
  if (WEB_ADDRESS.test(safe)) return safe;
  const sitePath = safe.startsWith('/') && !safe.startsWith('//') && !safe.startsWith('/\\');
  return sitePath ? safe : undefined;
}
