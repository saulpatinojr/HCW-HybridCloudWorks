/**
 * /about: who writes this site, and how to get in touch.
 *
 * Until 2026-12-26 this page also carried the speaking block and the whole
 * certification list. The menu is now About, Speaking and Certifications,
 * each a page of its own: the talks are on `/speaking`, the certifications
 * on `/certifications`, and what used to be the Contact page is the last
 * section here (`about/ContactSection.jsx`, linked as `/about#contact`).
 *
 * TWO OLDER ADDRESSES STILL WORK. A certification's window used to be opened
 * by `/about?certification=<id>`; such a link is sent on to the same window
 * on `/certifications`. And `/contact` is sent here (App.jsx and
 * staticwebapp.config.json).
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React, { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import AboutHero from './about/AboutHero';
import ContactSection, { CONTACT_SECTION_ID } from './about/ContactSection';
import { CERTIFICATIONS_PATH, readCertificationLink } from './about/certificationLinks';
import { useInBrowser } from './about/useInBrowser';
import { OWNER_NAME } from './about/aboutProfile';

const SITE = 'https://hybridcloudworks.com';
const TITLE = `About ${OWNER_NAME} | Hybrid Cloud Works`;
const DESCRIPTION = `Who ${OWNER_NAME} is, what this site covers, and how to get in touch.`;

/**
 * Bring the Contact section into view when the address asks for it
 * (`/about#contact`). A link inside the site changes the address without
 * loading a page, so the browser does not go to the section by itself, and
 * the site's own "new page" step (components/shared/ScrollToTop.jsx) leaves
 * an address with a `#` alone. So this does that step's three jobs for the
 * section: scroll to it, move focus to it, and say where the visitor is now.
 */
function useScrollToContact() {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash !== `#${CONTACT_SECTION_ID}`) return undefined;
    const section = document.getElementById(CONTACT_SECTION_ID);
    if (!section) return undefined;
    section.focus?.({ preventScroll: true });
    section.scrollIntoView?.({ block: 'start' });
    // A frame later, as ScrollToTop does: the page's title is set after this.
    const frame = requestAnimationFrame(() => {
      const announcer = document.getElementById('route-announcer');
      if (announcer) announcer.textContent = `Contact, ${document.title}`;
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key]);
}

export default function AboutPage() {
  const [searchParams] = useSearchParams();
  // Read only once the page is past its first draw (useInBrowser.js): the
  // page built ahead of time knows nothing of the address's query, and a
  // first draw that differs from it is a hydration error.
  const inBrowser = useInBrowser();
  const oldCertificationLink = inBrowser && readCertificationLink(searchParams);
  useScrollToContact();

  if (oldCertificationLink) {
    return <Navigate to={`${CERTIFICATIONS_PATH}?${searchParams}`} replace />;
  }

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE}/about`} />
      </Helmet>

      <div className="relative grow w-full max-w-400 mx-auto px-4 md:px-8 py-10 space-y-24 bg-background text-foreground">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-32 right-0 h-80 w-80 rounded-full bg-[radial-gradient(circle_at_center,rgba(172,183,174,0.14),transparent_70%)] blur-2xl"></div>
          <div className="absolute bottom-0 left-10 h-65 w-65 rounded-full bg-[radial-gradient(circle_at_center,rgba(194,180,144,0.12),transparent_70%)] blur-2xl"></div>
        </div>

        <AboutHero />

        <ContactSection />
      </div>
    </>
  );
}
