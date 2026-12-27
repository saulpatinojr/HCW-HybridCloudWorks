/**
 * The Certification Registry of the Certifications page (#842; on the About
 * page until 2026-12-26): heading, then one of four
 * bodies — loading, error, empty, or the issuer groups. Moved out of
 * AboutPage.jsx on 2026-10-04 unchanged; the data is useCertifications.js.
 */
import React from 'react';
import IssuerSection from './IssuerSection';

function Loading() {
  return (
    <p role="status" className="m-0 rounded-xl bg-low p-8 text-ink-2">
      Loading the certifications.
    </p>
  );
}

function LoadError({ error }) {
  return (
    <div className="rounded-xl bg-warn-soft p-8 text-warn">
      <h3 className="type-card-title">Error Loading Certifications</h3>
      <p className="mt-2">{error}</p>
    </div>
  );
}

function Empty() {
  return (
    <div className="rounded-xl bg-low p-8">
      <h3 className="type-card-title text-ink">No certifications found</h3>
      <p className="mt-2 text-ink-2">The list is being updated. Please check back soon.</p>
    </div>
  );
}

function RegistryBody({ registry, onOpen }) {
  const { loading, error, issuerOrder, certificationsByIssuer, expandedSections, toggleSection } =
    registry;
  if (loading) return <Loading />;
  if (error) return <LoadError error={error} />;
  if (issuerOrder.length === 0) return <Empty />;
  return (
    <div className="space-y-6">
      {issuerOrder.map((issuer) => (
        <IssuerSection
          key={issuer}
          issuer={issuer}
          certs={certificationsByIssuer[issuer] || []}
          isExpanded={expandedSections[issuer] !== false}
          onToggle={toggleSection}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

/**
 * `registry` is the page's one read of the list (useCertifications), shared
 * with the certification window; `onOpen(cert, view)` opens that window.
 */
export default function CertificationRegistry({ registry, sectionRef, onOpen }) {
  return (
    <section ref={sectionRef} aria-labelledby="certification-registry">
      <h2 id="certification-registry" className="sr-only">
        Certification Registry
      </h2>
      <RegistryBody registry={registry} onOpen={onOpen} />
    </section>
  );
}
