/**
 * /about — the composition root (#842, 2026-10-04): the hero, the speaking
 * widget, the certification registry, and the badge modal the registry
 * opens. Each section is its own module under ./about; this file only
 * arranges them and holds what they share: the certification list, and the
 * certification window the address opens. Until 2026-10-04 everything below
 * lived in this one component, 70 return statements and a complexity of 130,
 * which qlty flagged on every PR that touched the file.
 */
import React, { useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from 'react-router';
import AboutHero from './about/AboutHero';
import SpeakingSection from './about/SpeakingSection';
import CertificationRegistry from './about/CertificationRegistry';
import CertificationModal from './about/CertificationModal';
import { certificationHref, readCertificationLink } from './about/certificationLinks';
import { useCertifications } from './about/useCertifications';
import { useInBrowser } from './about/useInBrowser';

export default function AboutPage() {
  // The certification window is opened by the address (`?certification=<id>`,
  // certificationLinks.js), so it can be linked to and Back closes it. The
  // list is read at once when the address names one; otherwise when the
  // registry scrolls into view, as before.
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // Read only once the page is past its first draw (useInBrowser.js): the
  // pre-built HTML has no window in it, and a window in the first draw is a
  // hydration error.
  const inBrowser = useInBrowser();
  const link = inBrowser ? readCertificationLink(searchParams) : null;
  const { sectionRef, certifications, ...registry } = useCertifications({ eager: Boolean(link) });
  const openWindow = useCallback(
    (cert, view) => navigate(certificationHref(cert.id, view)),
    [navigate]
  );
  // Closing replaces the window's entry, so Back leaves the page and never
  // opens a window the visitor has closed.
  const closeModal = useCallback(() => navigate('/about', { replace: true }), [navigate]);

  return (
    <>
      <Helmet>
        <title>About Saul Patino | Hybrid Cloud Works</title>
      </Helmet>

      <main className="relative grow w-full max-w-400 mx-auto px-4 md:px-8 py-10 space-y-16 bg-background text-foreground">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-32 right-0 h-80 w-80 rounded-full bg-[radial-gradient(circle_at_center,rgba(172,183,174,0.14),transparent_70%)] blur-2xl"></div>
          <div className="absolute bottom-0 left-10 h-65 w-65 rounded-full bg-[radial-gradient(circle_at_center,rgba(194,180,144,0.12),transparent_70%)] blur-2xl"></div>
        </div>

        {/* HERO SECTION */}
        <AboutHero />

        {/* SPEAKING ENGAGEMENTS */}
        <SpeakingSection />

        {/* CERTIFICATION REGISTRY */}
        <CertificationRegistry registry={registry} sectionRef={sectionRef} onOpen={openWindow} />
      </main>

      {/* THE CERTIFICATION WINDOW */}
      <CertificationModal
        link={link}
        certs={certifications}
        loading={registry.loading}
        onClose={closeModal}
      />
    </>
  );
}
