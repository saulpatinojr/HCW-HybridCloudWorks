/**
 * /certifications: the certification list, by issuer, and the window that
 * shows one certification's badge, evidence and prerequisites.
 *
 * Until 2026-12-26 the list was the last section of the About page. It moved
 * here unchanged when the menu became About, Speaking and Certifications;
 * the parts are still under ./about (the registry, the window, the links and
 * the list's loader), because nothing about them changed but the page they
 * sit on.
 *
 * The window is opened by the address (`?certification=<id>`,
 * about/certificationLinks.js), so it can be linked to and Back closes it.
 * The list is the page's main content, so it is read as soon as the page
 * opens; on the About page it waited until the visitor scrolled to it.
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React, { useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from 'react-router';
import CertificationRegistry from './about/CertificationRegistry';
import CertificationModal from './about/CertificationModal';
import {
  CERTIFICATIONS_PATH,
  certificationHref,
  readCertificationLink,
} from './about/certificationLinks';
import { useCertifications } from './about/useCertifications';
import { useInBrowser } from './about/useInBrowser';
import { OWNER_NAME } from './about/aboutProfile';

const SITE = 'https://hybridcloudworks.com';
const TITLE = `Certifications | ${OWNER_NAME} | Hybrid Cloud Works`;
const DESCRIPTION = `The certifications ${OWNER_NAME} holds, by issuer, with the badge and evidence for each.`;

export default function CertificationsPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // Read only once the page is past its first draw (useInBrowser.js): the
  // page built ahead of time has no window in it, and a window in the first
  // draw is a hydration error.
  const inBrowser = useInBrowser();
  const link = inBrowser ? readCertificationLink(searchParams) : null;
  const { sectionRef, certifications, ...registry } = useCertifications({ eager: true });
  const openWindow = useCallback(
    (cert, view) => navigate(certificationHref(cert.id, view)),
    [navigate]
  );
  // Closing replaces the window's entry, so Back leaves the page and never
  // opens a window the visitor has closed.
  const closeModal = useCallback(
    () => navigate(CERTIFICATIONS_PATH, { replace: true }),
    [navigate]
  );

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE}${CERTIFICATIONS_PATH}`} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
      </Helmet>

      <div className="relative w-full max-w-400 mx-auto px-4 md:px-8 py-10 space-y-10 bg-background text-foreground">
        <header className="space-y-5 max-w-5xl">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
            Certifications
          </h1>
          <p className="text-base sm:text-lg text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
            The certifications I hold, grouped by who issued them. Open one to see its badge, the
            evidence behind it and what came before it.
          </p>
        </header>

        <CertificationRegistry registry={registry} sectionRef={sectionRef} onOpen={openWindow} />
      </div>

      <CertificationModal
        link={link}
        certs={certifications}
        // `reading`, not `loading`: on a page built with its list the list
        // is on screen at once, but the window needs the full one.
        loading={registry.loading || registry.reading}
        onClose={closeModal}
      />
    </>
  );
}
