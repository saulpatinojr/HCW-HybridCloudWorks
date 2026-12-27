/**
 * The building blocks the certification and microcredential detail pages
 * share: the "not found" page, a card section with an icon heading, the
 * topic grid, the numbered module list, the "study next" links, the sidebar
 * buttons, the prerequisites card, one row of quick stats, and the link back.
 */
import React from 'react';
import { Link } from 'react-router';
import { CertButton, certButtonClass } from '@/components/education/CertButton';
import { sourcedPassRate } from '@/lib/certPassRate';

const CARD = 'rounded-xl border bg-card p-6';

/** The page shown when the slug in the address matches no entry. */
export function DetailNotFound({ heading, noun, slug, backTo, backLabel }) {
  return (
    <div className="page-shell flex-grow">
      <h1 className="type-page-title m-0 text-ink">{heading}</h1>
      <p className="type-lead mt-3 mb-6 text-ink-2">
        {`The ${noun} `}
        <code className="font-mono">{slug}</code>
        {' was not found.'}
      </p>
      <Link to={backTo} className={certButtonClass()}>
        {backLabel}
      </Link>
    </div>
  );
}

/**
 * A pass rate and the link to the page that states it, the one way every
 * certification screen draws it. Give it what `sourcedPassRate` answered;
 * it draws nothing for a figure with no source.
 */
export function PassRateWithSource({ passRate }) {
  if (!passRate) return null;
  return (
    <>
      {passRate.rate}{' '}
      <a
        href={passRate.source}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Source for the pass rate (opens in a new tab)"
        className="inline-block py-1 px-1 underline text-sm font-normal text-inherit"
      >
        source
      </a>
    </>
  );
}

/**
 * Study hours, prep time and the pass rate under the hero's title. The pass
 * rate is shown only when the row records where the figure comes from
 * (lib/certPassRate.js), with a link to that page.
 */
export function HeroStats({ cert }) {
  const passRate = sourcedPassRate(cert);
  const figures = [
    ['Study Hours', cert.hours ? `${cert.hours} hours` : null],
    ['Prep Time', cert.prepTime],
    ['Avg. Pass Rate', passRate && <PassRateWithSource passRate={passRate} />],
  ].filter(([, value]) => value);
  return (
    <dl className="m-0 flex flex-wrap gap-x-10 gap-y-3">
      {figures.map(([name, value]) => (
        <div key={name}>
          <dt className="text-sm">{name}</dt>
          <dd className="type-card-title m-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A card with a heading. */
export function DetailSection({ title, children }) {
  return (
    <section className={CARD}>
      <h2 className="type-card-title m-0 mb-4 text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** Short lines side by side, each with a tick. */
export function TopicGrid({ topics }) {
  return (
    <ul className="m-0 grid list-none gap-x-6 gap-y-3 p-0 sm:grid-cols-2">
      {topics.map((topic) => (
        <li key={topic} className="flex items-start gap-2 text-ink">
          <span className="material-symbols-outlined icon-20 mt-0.5 text-tone" aria-hidden="true">
            check
          </span>
          {topic}
        </li>
      ))}
    </ul>
  );
}

const ROW_LINK = 'text-link underline decoration-1 underline-offset-4';

/** Outside study modules in order, each opening in a new tab. */
export function NumberedModuleLinks({ modules }) {
  return (
    <ol className="hub-path-steps">
      {modules.map((module) => (
        <li key={module.url}>
          <a href={module.url} target="_blank" rel="noopener noreferrer" className={ROW_LINK}>
            {module.title}
          </a>
        </li>
      ))}
    </ol>
  );
}

/** Other certifications to take next, with the vendor prefix (`stripTitle`) taken off. */
export function NextCertLinks({ certs, hrefFor, stripTitle }) {
  return (
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
      {certs.map((next) => (
        <li key={next.slug ?? next.code} className="flex">
          <Link
            to={hrefFor(next)}
            className="group w-full rounded-lg bg-low p-4 text-ink no-underline hover:bg-mid"
          >
            <b className="block font-semibold group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
              {next.title.replace(stripTitle, '')}
            </b>
            <span className="text-sm text-ink-2">{next.code}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The sidebar's buttons: the vendor page always, the exam guide and the
 * practice questions when the entry has them.
 */
export function CertSidebarLinks({ cert, labels }) {
  return (
    <div className={`${CARD} grid gap-3`}>
      <CertButton href={cert.learnUrl} wide>
        {labels.learn}
      </CertButton>
      {cert.studyGuideUrl && (
        <CertButton href={cert.studyGuideUrl} look="quiet" wide>
          {labels.guide}
        </CertButton>
      )}
      {cert.practiceUrl && (
        <CertButton href={cert.practiceUrl} look="quiet" wide>
          {labels.practice}
        </CertButton>
      )}
    </div>
  );
}

/** The sidebar card that states what to know before starting. */
export function PrerequisitesCard({ text }) {
  return (
    <div className={CARD}>
      <h3 className="type-card-title m-0 mb-2 text-ink">Before you start</h3>
      <p className="m-0 text-ink-2">{text}</p>
    </div>
  );
}

/** A card of facts: [name, value] pairs, leaving out what has no value. */
export function FactsCard({ title, facts }) {
  return (
    <div className={CARD}>
      <h3 className="type-card-title m-0 mb-2 text-ink">{title}</h3>
      <dl className="m-0">
        {facts
          .filter(([, value]) => value !== null && value !== undefined && value !== '')
          .map(([name, value]) => (
            <div
              key={name}
              className="flex justify-between gap-4 border-b py-3 last:border-b-0 last:pb-0"
            >
              <dt className="text-ink-2">{name}</dt>
              <dd className="m-0 text-right font-semibold text-ink">{value}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

/**
 * The opening of a detail page: the way back, one line on what kind of thing
 * it is, its name, what it is for, and its figures. `beside` is what stands at
 * its right on a wide screen, the study podcast for one.
 */
export function DetailHero({ backTo, backLabel, kind, title, notice, lead, figures, beside }) {
  return (
    <>
      <BackLink to={backTo} label={backLabel} />
      <header className="mt-2 mb-10 gap-8 rounded-xl bg-soft p-6 text-on-soft md:p-8 lg:flex lg:items-start lg:gap-12">
        <div className="min-w-0 flex-1">
          <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">{kind}</p>
          <h1 className="type-page-title mt-2 mb-0 text-on-soft">{title}</h1>
          {notice}
          <p className="type-lead mt-4 mb-6">{lead}</p>
          {figures}
        </div>
        {beside}
      </header>
    </>
  );
}

/** The link at the foot of the sidebar back to the provider's education page. */
export function BackLink({ to, label }) {
  return (
    <Link to={to} className={`inline-flex min-h-11 items-center font-semibold ${ROW_LINK}`}>
      {label}
    </Link>
  );
}
