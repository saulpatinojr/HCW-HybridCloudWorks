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
import CertStatusBadge from '@/components/education/CertStatusBadge';
import CatalogueFreshness from '@/components/education/CatalogueFreshness';
import { useToday } from '@/lib/certStatus';

function LevelBadge({ level, levelMeta }) {
  const meta = levelMeta?.[level];
  return (
    <span
      className={`inline-flex px-2 py-0.5 rounded-full border text-xs font-bold uppercase tracking-wider ${
        meta?.badge || 'bg-slate-500/20 border-slate-500/40 text-slate-300'
      }`}
    >
      {meta?.label || level}
    </span>
  );
}

/**
 * The small line beside a learning path's label: its level and how long it
 * takes, whichever the data has. `duration` is the vendor's own words ("25
 * minutes") for a path shorter than an hour, where `hours` would have to
 * round; Docker's modules (#778) are the first to need it. A path with
 * neither shows nothing, rather than a stray separator.
 */
export function pathMeta(path) {
  const length = path.duration || (path.hours ? `${path.hours} h` : null);
  return [path.level, length].filter(Boolean).join(' · ');
}

export default function EducationTracks({
  certifications = [],
  learningPaths = [],
  resources = [],
  levelMeta = {},
  filterLevels = ['All'],
  dataAsOf,
  dataSource,
}) {
  const [level, setLevel] = useState('All');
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
    <div className="flex flex-col gap-12">
      <section aria-label="Certification tracks">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="type-section-title text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-1 h-6 bg-primary rounded-full" aria-hidden="true"></span>
              Certification Tracks
            </h2>
            <CatalogueFreshness asOf={dataAsOf} source={dataSource} className="mt-1" />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by level">
            {filterLevels.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setLevel(option)}
                aria-pressed={level === option}
                className={`touch-target px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  level === option
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-primary/60'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((cert) => (
            <a
              key={cert.id || cert.code}
              href={cert.learnUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`glass glass-hover rounded-xl p-6 flex flex-col gap-3 border-l-4 ${
                levelMeta?.[cert.level]?.accent || 'border-l-slate-500'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-primary tracking-widest uppercase">
                  {cert.code}
                </span>
                <LevelBadge level={cert.level} levelMeta={levelMeta} />
              </div>
              <CertStatusBadge cert={cert} today={today} className="self-start" />
              <h3 className="text-sm font-bold text-foreground leading-snug">{cert.title}</h3>
              {cert.issuer ? (
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Issued by {cert.issuer}
                </p>
              ) : null}
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {cert.description}
              </p>
              {Array.isArray(cert.topics) && cert.topics.length > 0 && (
                <div className="flex gap-1 flex-wrap">
                  {cert.topics.map((topic) => (
                    <span
                      key={topic}
                      className="text-xs bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-auto flex items-center gap-3 text-xs text-slate-500">
                {cert.examCode ? <span className="font-mono">{cert.examCode}</span> : null}
                {cert.hours ? <span>{cert.hours} h</span> : null}
                {cert.prepTime ? <span>{cert.prepTime}</span> : null}
              </div>
            </a>
          ))}
          {visible.length === 0 && (
            <p className="text-sm text-slate-500 col-span-full">No tracks at this level yet.</p>
          )}
        </div>
      </section>

      {learningPaths.length > 0 && (
        <section aria-label="Learning paths">
          <h2 className="type-section-title text-slate-900 dark:text-white flex items-center gap-2 mb-6">
            <span className="w-1 h-6 bg-primary rounded-full" aria-hidden="true"></span>
            Learning Paths
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {learningPaths.map((path) => (
              <div key={path.id} className="glass rounded-xl p-6 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-primary tracking-widest uppercase">
                    {path.certCode}
                  </span>
                  <span className="text-xs text-slate-500">{pathMeta(path)}</span>
                </div>
                <h3 className="text-sm font-bold text-foreground">{path.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">{path.description}</p>
                {Array.isArray(path.modules) && path.modules.length > 0 && (
                  <ol className="list-decimal list-inside text-xs text-slate-700 dark:text-slate-300 space-y-1">
                    {path.modules.map((m) => (
                      <li key={m.title}>{m.title}</li>
                    ))}
                  </ol>
                )}
                {path.certUrl && (
                  <a
                    href={path.certUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-auto text-xs font-semibold text-primary hover:underline"
                  >
                    {path.linkLabel || `View ${path.certCode} details`} ↗
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {resources.length > 0 && (
        <section aria-label="Resources">
          <h2 className="type-section-title text-slate-900 dark:text-white flex items-center gap-2 mb-6">
            <span className="w-1 h-6 bg-primary rounded-full" aria-hidden="true"></span>
            Resources
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {resources.map((resource) => (
              <a
                key={resource.id}
                href={resource.url}
                target="_blank"
                rel="noopener noreferrer"
                className="glass glass-hover rounded-xl p-6 flex gap-3"
              >
                <div className="size-10 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                  <span
                    className="material-symbols-outlined text-primary icon-16"
                    aria-hidden="true"
                  >
                    {resource.icon || 'link'}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 uppercase tracking-wider">
                    {resource.type}
                  </div>
                  <h3 className="text-sm font-bold text-foreground leading-snug">
                    {resource.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    {resource.description}
                  </p>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
