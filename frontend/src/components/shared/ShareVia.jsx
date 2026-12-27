import React, { useMemo } from 'react';
import { useLocation } from 'react-router';
import { SITE_ORIGIN } from '@/lib/livePages';

// LinkedIn icon SVG (since lucide-react v1.14.0 removed brand icons)
const LinkedInIcon = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
  </svg>
);

function buildShareUrl(baseUrl, params) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (!value) return;
    searchParams.set(key, value);
  });
  return `${baseUrl}?${searchParams.toString()}`;
}

const SHARE_LINK =
  'inline-flex min-h-11 items-center gap-2 rounded-btn bg-mid px-4 font-semibold text-ink no-underline hover:bg-high';

/**
 * The page's own links to share it. The address comes from the route and not
 * from the browser: a page is built ahead of time with no browser address, and
 * what was built stays in the link, so it used to share "about:blank".
 */
export default function ShareVia({ title = '', summary = '' }) {
  const { pathname } = useLocation();
  const currentUrl = `${SITE_ORIGIN}${pathname}`;

  const links = useMemo(() => {
    const shareText = summary ? `${title} - ${summary}` : title;
    return {
      linkedin: buildShareUrl('https://www.linkedin.com/sharing/share-offsite/', {
        url: currentUrl,
      }),
      x: buildShareUrl('https://twitter.com/intent/tweet', {
        url: currentUrl,
        text: shareText,
      }),
    };
  }, [currentUrl, summary, title]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={links.linkedin} target="_blank" rel="noreferrer" className={SHARE_LINK}>
        <LinkedInIcon className="h-4 w-4" />
        Share on LinkedIn
      </a>
      <a href={links.x} target="_blank" rel="noreferrer" className={SHARE_LINK}>
        Share on X
      </a>
    </div>
  );
}
