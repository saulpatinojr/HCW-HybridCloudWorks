/**
 * A certification hub's featured credential beside its catalogue: where to
 * start, what it covers and how long it takes, then the list of every
 * certification and a way in for a newcomer. The Terraform, Google Cloud,
 * GitHub and FinOps hubs pass their own words.
 */
import React from 'react';
import { Link } from 'react-router';
import { CertButton, certButtonClass } from '@/components/education/CertButton';
import CertStatusBadge from '@/components/education/CertStatusBadge';
import FeaturedTopicList from '@/components/education/FeaturedTopicList';

/** Every certification of the hub, in a list that scrolls on its own. */
export function CatalogueList({ certifications }) {
  return (
    <section className="rounded-xl border bg-card p-6">
      <h3 className="type-card-title m-0 mb-4 text-ink">All certifications</h3>
      {/* A list that scrolls and holds nothing focusable: the region takes
          Tab itself, so the arrow keys can scroll it (#2029). */}
      <div
        role="region"
        aria-label="All certifications"
        tabIndex={0}
        className="max-h-80 overflow-y-auto pr-1"
      >
        <ul className="m-0 list-none p-0">
          {certifications.map((cert) => (
            <li key={cert.id} className="border-b py-3 first:pt-0 last:border-b-0">
              <b className="block font-semibold text-ink">{cert.title}</b>
              <span className="text-sm text-ink-2">
                {[cert.code, cert.level].filter(Boolean).join(', ')}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Where a newcomer begins. */
export function GettingStarted({ text, href, label }) {
  return (
    <section className="rounded-xl bg-soft p-6 text-on-soft">
      <h3 className="type-card-title m-0 text-on-soft">Getting started</h3>
      <p className="mt-2 mb-6">{text}</p>
      <CertButton href={href} wide>
        {label}
      </CertButton>
    </section>
  );
}

export default function FeaturedCertSection({
  featuredCert,
  certifications,
  allCerts,
  gettingStarted,
  hrefFor,
  today,
}) {
  return (
    <section className="mb-16 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {featuredCert && (
        <article className="rounded-xl border bg-card p-6 md:p-8">
          <p className="m-0 flex flex-wrap items-center gap-2 font-semibold text-ink-2">
            {['Start here', featuredCert.code, featuredCert.level].filter(Boolean).join(', ')}
            <CertStatusBadge cert={featuredCert} today={today} />
          </p>
          <h2 className="type-section-title mt-1 mb-0 text-ink">{featuredCert.title}</h2>
          <p className="type-lead mt-3 mb-6 text-ink-2">{featuredCert.description}</p>
          <dl className="mb-6 flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="text-sm text-ink-2">Hours of study</dt>
              <dd className="type-card-title m-0 text-ink">{featuredCert.hours}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-2">Preparation</dt>
              <dd className="type-card-title m-0 text-ink">{featuredCert.prepTime}</dd>
            </div>
          </dl>
          <FeaturedTopicList topics={featuredCert.topics} />
          <div className="mt-8 flex flex-wrap gap-3">
            {hrefFor ? (
              <Link to={hrefFor(featuredCert)} className={certButtonClass()}>
                Open this certification
              </Link>
            ) : (
              <CertButton href={featuredCert.learnUrl}>Start preparing</CertButton>
            )}
            <CertButton href={allCerts.href} look="quiet">
              {allCerts.label}
            </CertButton>
          </div>
        </article>
      )}

      <aside className="grid gap-6">
        <CatalogueList certifications={certifications} />
        {gettingStarted && <GettingStarted {...gettingStarted} />}
      </aside>
    </section>
  );
}
