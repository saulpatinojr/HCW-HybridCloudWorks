/**
 * One certification on the Certifications page's registry (#842). Moved out of
 * AboutPage.jsx on 2026-10-04 unchanged. The badge opens the badge's own
 * window; the Document and Award icons open the certification's window on
 * Evidence and on Prerequisites, and each is there only when the
 * certification has that to show (owner decision 2026-12-26).
 */
import React from 'react';
import { Link } from 'react-router';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { certDates, isRetiredCert } from './certificationDates';
import { certificationHref } from './certificationLinks';

/**
 * The two icons beside the verify tick: Evidence (a document) and
 * Prerequisites (an award). Each is a link to this certification's window on
 * that view, so it has a real address. An icon is drawn only when its view
 * has something to show: a certification with no public evidence has no
 * Document icon, and one with no prerequisite has no Award icon.
 */
function ViewLink({ cert, view, icon, label, count }) {
  if (!count) return null;
  return (
    <Link
      to={certificationHref(cert.id, view)}
      className="touch-target flex size-8 items-center justify-center rounded-sm text-link hover:bg-mid"
      aria-label={`${label} for ${cert.name}`}
      title={label}
    >
      <span className="material-symbols-outlined icon-20" aria-hidden="true">
        {icon}
      </span>
    </Link>
  );
}

/** The words that say a certification no longer stands. */
function Status({ children }) {
  return (
    <span className="rounded-full bg-mid px-3 py-1 text-sm font-semibold text-ink-2">
      {children}
    </span>
  );
}

const CertificationCard = ({ cert, onOpen }) => {
  const isRetired = isRetiredCert(cert);
  const { isExpired, dateLabel, dateValue } = certDates(cert);
  const over = isRetired || isExpired;

  return (
    <article className="flex h-full flex-col gap-4 rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        {cert.image_url ? (
          <button
            type="button"
            onClick={() => onOpen(cert, 'badge')}
            className="flex size-20 shrink-0 cursor-pointer items-center justify-center rounded-md bg-white p-1"
            aria-label={`View badge for ${cert.name}`}
          >
            <img
              src={resolveMediaUrl(cert.image_url)}
              alt={`${cert.issuer} badge`}
              loading="lazy"
              decoding="async"
              className={`size-full object-contain ${over ? 'opacity-60 grayscale' : ''}`}
              onError={(e) => {
                console.error('Image load failed for:', cert.name, cert.image_url);
                e.target.style.opacity = '0.5';
                e.target.setAttribute('alt', 'Image Failed');
              }}
            />
          </button>
        ) : (
          <div className="flex size-20 items-center justify-center rounded-md bg-mid">
            <span aria-hidden="true" className="material-symbols-outlined text-ink-2">
              image_not_supported
            </span>
          </div>
        )}
        {over && <Status>{isRetired ? 'Retired' : 'Expired'}</Status>}
      </div>

      <div className="grow">
        <h4 className="font-semibold text-ink">{cert.name}</h4>
        <p className="mt-1 text-sm text-ink-2">
          {cert.code && <span className="block">{cert.code}</span>}
          {dateLabel} {dateValue}
        </p>
      </div>

      <div className="flex items-center gap-1">
        {cert.verify_url ? (
          <a
            href={cert.verify_url}
            target="_blank"
            rel="noopener noreferrer"
            className="touch-target flex size-8 items-center justify-center rounded-sm text-ok hover:bg-mid"
            aria-label={`Verify ${cert.name}`}
            title="Verify"
          >
            <span aria-hidden="true" className="material-symbols-outlined icon-20">
              check_box
            </span>
          </a>
        ) : (
          <span
            role="img"
            className="flex size-8 items-center justify-center text-ink-2"
            aria-label={`Verification unavailable for ${cert.name}`}
          >
            <span aria-hidden="true" className="material-symbols-outlined icon-20">
              check_box
            </span>
          </span>
        )}
        <ViewLink
          cert={cert}
          view="evidence"
          icon="description"
          label="Evidence"
          count={cert.evidence?.length || 0}
        />
        <ViewLink
          cert={cert}
          view="prerequisites"
          icon="workspace_premium"
          label="Prerequisites"
          count={cert.prerequisites?.length || 0}
        />
      </div>
    </article>
  );
};

export default CertificationCard;
