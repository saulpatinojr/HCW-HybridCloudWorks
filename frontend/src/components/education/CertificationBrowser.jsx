/**
 * The filters and the cards of a certification hub: one page of its catalogue
 * at a time. The page around it owns the state, the heading and the pagination
 * (useCertificationCarousel); the colors are the hub's own, from its theme.
 */
import React from 'react';
import { Link } from 'react-router';
import CertStatusBadge from '@/components/education/CertStatusBadge';
import FilterChips from '@/components/shared/FilterChips';

/** One certification: the card opens the issuer's page, or the page's own when it has one. */
function CertCard({ cert, today, to }) {
  const words = (
    <>
      <span className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-2">
        {[cert.code, cert.level].filter(Boolean).join(', ')}
        <CertStatusBadge cert={cert} today={today} />
      </span>
      <h3 className="type-card-title">{cert.title}</h3>
      <p className="line-clamp-3">{cert.description}</p>
      <span className="hub-card-parts">
        {cert.topics.slice(0, 2).join(', ')}
        {cert.hours ? `, ${cert.hours} hours of study` : ''}
      </span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className="hub-card hub-card-guide">
        {words}
      </Link>
    );
  }
  return (
    <a
      href={cert.learnUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="hub-card hub-card-guide"
    >
      {words}
    </a>
  );
}

export default function CertificationBrowser({
  filterLevels,
  statusFilters,
  levelFilter,
  statusFilter,
  onLevelFilter,
  onStatusFilter,
  certs,
  today,
  hrefFor,
}) {
  return (
    <>
      <div className="mb-6 flex flex-wrap gap-x-8 gap-y-3">
        <FilterChips
          label="Level"
          options={filterLevels}
          value={levelFilter}
          onChange={onLevelFilter}
        />
        {statusFilters.length > 1 && (
          <FilterChips
            label="Status"
            options={statusFilters}
            value={statusFilter}
            onChange={onStatusFilter}
          />
        )}
      </div>

      {certs.length === 0 ? (
        <p className="m-0 rounded-xl bg-low px-6 py-12 text-ink-2">
          No certifications match the selected filters.
        </p>
      ) : (
        <div className="hub-cards hub-cards-guide" data-columns="4">
          {certs.map((cert) => (
            <CertCard key={cert.id} cert={cert} today={today} to={hrefFor?.(cert)} />
          ))}
        </div>
      )}
    </>
  );
}
