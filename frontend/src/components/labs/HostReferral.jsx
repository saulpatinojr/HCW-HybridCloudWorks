/**
 * The referral line on the labs pages (owner decision 2026-12-05, #666): the
 * Hybrid Lab host is a server rented from Hostinger, and the owner's link
 * from Hostinger's referral programme may appear on the public labs pages
 * and nowhere else on the site. `LabsLearnPage.jsx` (the index and each
 * provider's list) and `LabPanePage.jsx` (each lab's own page) render it;
 * public-copy.test.js allows the vendor's name in this file only.
 *
 * THE LINK LIVES IN THE ADMIN PORTAL, NOT HERE (owner decision 2026-12-05:
 * anything unique to the owner is kept behind sign-in, never in a public
 * file). It is set on Admin → Labs → Settings and read from
 * GET public/labs/host-referral by hooks/useHostReferralUrl.js. Until it is
 * set, while the answer is on its way, and when the server has no such
 * route yet (a 404), the link is empty, and an empty link renders nothing
 * (not even a wrapper), so the pages look exactly as they did before.
 *
 * WHAT IT SAYS, AND WHY.
 *   - The disclosure is in the visible sentence ("our referral link", "earns
 *     a commission"), not only in a label, so a reader knows before clicking
 *     that the link pays the site.
 *   - `rel="sponsored"` is how Google asks for a paid or affiliate link to
 *     be marked; `noopener noreferrer` as on every other new-tab link here.
 *   - The name only, no logo: the vendor's brand rules allow the name but
 *     not the logo outside its affiliate programme.
 *   - "server", never the hosting product's own name: public-copy.test.js
 *     refuses that word (`labHost`).
 *
 * The pre-rendered HTML never has the line: the link is read in an effect,
 * which does not run while the page is built, so the build and hydration
 * both start with an empty link and match. The line appears after hydration.
 */
import React from 'react';
import useHostReferralUrl, { readHostReferralUrl } from '@/hooks/useHostReferralUrl';

/**
 * One quiet line saying where the lab host runs, with the referral link.
 * @param {object} props
 * @param {string} [props.url] the referral link; when left out, the one set
 *   on Admin → Labs → Settings. Empty renders nothing.
 * @param {string} [props.className] spacing the page adds around the line
 */
export default function HostReferral({ url, className = '' }) {
  const configured = useHostReferralUrl();
  const link = url === undefined ? configured : readHostReferralUrl({ hostReferralUrl: url });
  if (!link) return null;
  return (
    <aside
      aria-label="Where the lab host runs"
      className={`text-sm text-slate-600 dark:text-slate-400 max-w-3xl ${className}`.trim()}
      data-testid="host-referral"
    >
      <p>
        The Hybrid Lab host is a server rented from Hostinger. If you want one for your own lab,
        this is our{' '}
        <a
          href={link}
          target="_blank"
          rel="sponsored noopener noreferrer"
          aria-label="referral link to Hostinger (opens in a new tab)"
          className="underline underline-offset-4 hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          data-testid="host-referral-link"
        >
          referral link to Hostinger
        </a>
        : if you buy through it, Hybrid Cloud Works earns a commission at no extra cost to you.
      </p>
    </aside>
  );
}
