/**
 * The data-driven body of a provider education page: certification tracks
 * with a level filter, learning paths, and resources — rendered from the
 * `data/<provider>/education.js` files Site-Main extracted (T-409).
 *
 * Site-Main renders these through a 712-line EducationTemplate that also
 * carries the hero, sidebar and official-resource rails the Azure/AWS pages
 * here still keep inline (D2 — a refactor the visitor cannot see). This is
 * the part a visitor CAN see: the Ansible and VMware tracks, paths and
 * resources that were three-card stubs before.
 *
 * A learning path may carry `linkLabel` for its link's words when the path is
 * not a certification's (Docker's documentation modules, #778), and
 * `duration` when the vendor states a time shorter than `hours` can say. A
 * certification may carry `issuer` when the provider is not the one who
 * awards it; Docker runs no exam of its own, so both of its rows do.
 */
import React, { useMemo, useState } from 'react';
import { CertButton } from '@/components/education/CertButton';
import CertStatusBadge from '@/components/education/CertStatusBadge';
import CatalogueFreshness from '@/components/education/CatalogueFreshness';
import RetiringCertifications from '@/components/education/RetiringCertifications';
import FilterChips from '@/components/shared/FilterChips';
import PageSection from '@/components/shared/PageSection';
import { LearningResourcesSection } from '@/pages/shared/education/EducationSections';
import { useCertRetirements } from '@/hooks/useCertRetirements';
import { useToday } from '@/lib/certStatus';

/**
 * The small line beside a learning path's label: its level and how long it
 * takes, whichever the data has. `duration` is the vendor's own words ("25
 * minutes") for a path shorter than an hour, where `hours` would have to
 * round; Docker's modules (#778) are the first to need it. A path with
 * neither shows nothing, rather than a stray separator.
 */
export function pathMeta(path) {
  const length = path.duration || (path.hours ? `${path.hours} h` : null);
  return [path.level, length].filter(Boolean).join(', ');
}

/** One certification: what it is, who awards it and what it asks for. */
function TrackCard({ cert, today }) {
  const facts = [cert.examCode, cert.hours ? `${cert.hours} hours of study` : null, cert.prepTime];
  return (
    <a
      href={cert.learnUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="hub-card hub-card-guide"
    >
      <span className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-2">
        {[cert.code, cert.level].filter(Boolean).join(', ')}
        <CertStatusBadge cert={cert} today={today} />
      </span>
      <h3 className="type-card-title">{cert.title}</h3>
      {cert.issuer ? <p>Issued by {cert.issuer}</p> : null}
      <p>{cert.description}</p>
      {Array.isArray(cert.topics) && cert.topics.length > 0 && (
        <span className="hub-card-parts">{cert.topics.join(', ')}</span>
      )}
      <span className="mt-2 text-sm text-ink-2">{facts.filter(Boolean).join(', ')}</span>
    </a>
  );
}

/** One learning path, its steps in the order they are taken. */
function PathCard({ path }) {
  return (
    <article className="flex flex-col rounded-xl border bg-card p-6 md:p-8">
      <p className="m-0 font-semibold text-ink-2">
        {[path.certCode, pathMeta(path)].filter(Boolean).join(', ')}
      </p>
      <h3 className="type-card-title mt-1 mb-0 text-ink">{path.title}</h3>
      <p className="mt-2 mb-4 text-ink-2">{path.description}</p>
      {Array.isArray(path.modules) && path.modules.length > 0 && (
        <ol className="hub-path-steps mb-6">
          {path.modules.map((module) => (
            <li key={module.title}>{module.title}</li>
          ))}
        </ol>
      )}
      {path.certUrl && (
        <span className="mt-auto">
          <CertButton href={path.certUrl} look="quiet">
            {path.linkLabel || `View ${path.certCode} details`}
          </CertButton>
        </span>
      )}
    </article>
  );
}

export default function EducationTracks({
  provider,
  certifications: catalogue = [],
  learningPaths = [],
  resources = [],
  filterLevels = ['All'],
  dataAsOf,
  dataSource,
}) {
  const [level, setLevel] = useState('All');
  const { certifications, live } = useCertRetirements(provider, catalogue);
  // "Today" for the status badges: the catalogue's own date while
  // pre-rendering and hydrating, the viewer's date after (see certStatus.js).
  // Every caller passes its DATA_AS_OF; useToday still pins a fixed day if
  // one does not, so hydration can never depend on the viewer's clock.
  const today = useToday(dataAsOf);
  const visible = useMemo(
    () => (level === 'All' ? certifications : certifications.filter((c) => c.level === level)),
    [certifications, level]
  );

  return (
    <div className="flex flex-col gap-16">
      <PageSection title="Certification tracks">
        <CatalogueFreshness asOf={dataAsOf} source={dataSource} className="mb-6" />
        <FilterChips
          label="Filter by level"
          options={filterLevels}
          value={level}
          onChange={setLevel}
          className="mb-6"
        />
        {visible.length === 0 ? (
          <p className="m-0 rounded-xl bg-low px-6 py-12 text-ink-2">
            No tracks at this level yet.
          </p>
        ) : (
          <div className="hub-cards hub-cards-guide" data-columns="3">
            {visible.map((cert) => (
              <TrackCard key={cert.id || cert.code} cert={cert} today={today} />
            ))}
          </div>
        )}
      </PageSection>

      <RetiringCertifications
        provider={provider}
        certifications={certifications}
        live={live}
        today={today}
        asOf={dataAsOf}
      />

      {learningPaths.length > 0 && (
        <PageSection title="Learning paths">
          <div className="grid gap-6 lg:grid-cols-2">
            {learningPaths.map((path) => (
              <PathCard key={path.id} path={path} />
            ))}
          </div>
        </PageSection>
      )}

      {resources.length > 0 && <LearningResourcesSection resources={resources} />}
    </div>
  );
}
