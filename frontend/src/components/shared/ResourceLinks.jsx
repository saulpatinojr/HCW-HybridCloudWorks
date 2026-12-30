/**
 * A list of links to follow next, drawn from data: each item is
 * `{ label, url }`, where `url` is a page on this site (it starts with one
 * `/`) or an https address somewhere else.
 *
 * A page on this site opens in the same tab, through the router. Anything
 * else opens in a new tab, says so to a screen reader ("opens in a new
 * tab", the wording the lab page's own resources list uses), and carries
 * `rel="noopener noreferrer"` so the page it opens cannot reach back into
 * this one. An address that is not safe to follow (lib/safeUrl.js) is left
 * out, and an empty list draws nothing, so no heading is ever left standing
 * over nothing.
 *
 * It writes no words of its own apart from the screen-reader note: every
 * label comes from the caller's data.
 */
import React from 'react';
import { Link } from 'react-router';
import { safeUrl } from '@/lib/safeUrl';

const LINK =
  'font-semibold text-ink underline underline-offset-4 hover:text-primary rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** Whether an address is a page on this site: one leading slash, never two (`//host` leaves the site). */
const isSitePath = (url) => url.startsWith('/') && !url.startsWith('//');

/** One link: the router's for a page on this site, a new tab for anything else. */
function ResourceLink({ item }) {
  if (isSitePath(item.url)) {
    return (
      <Link to={item.url} className={LINK}>
        {item.label}
      </Link>
    );
  }
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={LINK}>
      {item.label}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * @param {object} props
 * @param {ReadonlyArray<{label: string, url: string}>} props.items
 * @param {string} [props.testId] `data-testid` for the list.
 */
export default function ResourceLinks({ items, testId }) {
  const safe = (items ?? []).filter((item) => safeUrl(item.url));
  if (safe.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2 list-none p-0 m-0" data-testid={testId}>
      {safe.map((item) => (
        <li key={item.url} className="text-sm break-words">
          <ResourceLink item={item} />
        </li>
      ))}
    </ul>
  );
}
