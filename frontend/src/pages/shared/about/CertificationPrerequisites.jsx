/**
 * The Prerequisites view of a certification's window: the certifications
 * that come before this one, each a link to that certification on this same
 * page. Following one keeps the visitor in the window, on this site and in
 * this tab; the window then shows the other certification, and its icons act
 * on that one.
 *
 * Only certifications that are themselves on the page are listed. The server
 * already leaves the others out of the published list; this checks again, so
 * a link here never leads to "not found".
 */
import React from 'react';
import { Link } from 'react-router';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { certificationHref } from './certificationLinks';
import { certDates } from './certificationDates';

export const NO_PREREQUISITES = 'This certification lists no prerequisites.';

/** The prerequisites of `cert` that the page shows, in the owner's order. */
export function shownPrerequisites(cert, certs) {
  const byId = new Map(certs.map((item) => [item.id, item]));
  return cert.prerequisites.map((id) => byId.get(id)).filter(Boolean);
}

export default function CertificationPrerequisites({ cert, certs }) {
  const listed = shownPrerequisites(cert, certs);
  if (listed.length === 0) {
    return (
      <p role="status" className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">
        {NO_PREREQUISITES}
      </p>
    );
  }
  return (
    <ul aria-label="Prerequisites" className="space-y-2">
      {listed.map((item) => {
        const { dateLabel, dateValue } = certDates(item);
        return (
          <li key={item.id}>
            <Link
              to={certificationHref(item.id)}
              className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/50 p-3 text-left hover:border-accent-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue transition-colors"
            >
              {item.image_url ? (
                <img
                  src={resolveMediaUrl(item.image_url)}
                  alt=""
                  loading="lazy"
                  className="h-12 w-12 shrink-0 object-contain"
                />
              ) : (
                <span
                  className="material-symbols-outlined flex h-12 w-12 shrink-0 items-center justify-center text-slate-400"
                  aria-hidden="true"
                >
                  workspace_premium
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-semibold text-slate-900 dark:text-white">
                  {item.name}
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300">
                  {[item.issuer, item.code, `${dateLabel}: ${dateValue}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span
                className="material-symbols-outlined text-[20px] text-slate-400"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
