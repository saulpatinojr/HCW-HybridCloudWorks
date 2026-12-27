/**
 * Sections the provider education pages share: the opening, the two official
 * links, the "Learning paths" picker and the "Learning resources" grid. Each
 * page passes its own words; the colors are the hub's own, from its theme.
 */
import React, { useState } from 'react';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import { CertButton, OpenInNewIcon } from '@/components/education/CertButton';

/** The page's opening: its name, a sentence, and the levels it covers. */
export function EducationHero({ title, levels, children }) {
  return (
    <PageIntro title={title} lead={children}>
      <ul aria-label="Levels" className="mt-4 mb-0 flex list-none flex-wrap gap-2 p-0">
        {levels.map((level) => (
          <li
            key={level}
            className="rounded-sm bg-soft px-3 py-1 text-sm font-semibold text-on-soft"
          >
            {level}
          </li>
        ))}
      </ul>
    </PageIntro>
  );
}

/** One link card to the issuer's own site, with its short address at the foot. */
function OfficialLinkCard({ href, icon, title, address, text }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-start gap-4 rounded-xl bg-soft p-6 text-on-soft no-underline md:gap-6 md:p-8"
    >
      <span className="material-symbols-outlined icon-32 shrink-0" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0">
        <h2 className="type-card-title m-0 text-on-soft group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
          {title}
        </h2>
        <span className="mt-2 block">{text}</span>
        <span className="mt-4 flex items-center gap-2 text-sm font-semibold break-all">
          <OpenInNewIcon />
          {address}
        </span>
      </span>
    </a>
  );
}

/** The official links side by side. Each entry: { href, icon, title, address, text }. */
export function OfficialLinksSection({ links }) {
  return (
    <section className="mb-16 grid grid-cols-1 gap-6 md:grid-cols-2">
      {links.map((link) => (
        <OfficialLinkCard key={link.href} {...link} />
      ))}
    </section>
  );
}

/** The drop-down that picks a path. */
function PathPicker({ paths, value, onChange }) {
  return (
    <select
      aria-label="Learning path"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-12 max-w-full cursor-pointer rounded-md border border-input bg-card px-4 text-base text-ink"
    >
      {paths.map((path, index) => (
        <option key={path.certCode} value={index}>
          {path.certCode}: {path.title}
        </option>
      ))}
    </select>
  );
}

/** The chosen path in full: what it is, its modules in order, and a link to the exam. */
function PathDetail({ path, issuer }) {
  return (
    <article className="grid gap-8 rounded-xl border bg-card p-6 md:p-8 lg:grid-cols-2 lg:gap-12">
      <div>
        <p className="m-0 font-semibold text-ink-2">
          {[path.certCode, path.level, `${path.hours} hours`].join(', ')}
        </p>
        <h3 className="type-section-title mt-1 mb-0 text-ink">{path.title}</h3>
        <p className="type-lead mt-3 mb-8 text-ink-2">{path.description}</p>
        <CertButton href={path.certUrl}>
          View {path.certCode} on {issuer}
        </CertButton>
      </div>
      <ol className="hub-path-steps" aria-label="Modules">
        {path.modules.map((module) => (
          <li key={module.title}>{module.title}</li>
        ))}
      </ol>
    </article>
  );
}

/**
 * "Learning paths": a drop-down of paths and the chosen one in full.
 * `issuer` finishes the button's words, "View CDL on <issuer>".
 */
export function LearningPathsSection({ paths, issuer }) {
  const [selectedPathId, setSelectedPathId] = useState(0);
  const selectedPath = paths[selectedPathId];
  return (
    <PageSection
      title="Learning paths"
      actions={<PathPicker paths={paths} value={selectedPathId} onChange={setSelectedPathId} />}
      className="mb-16"
    >
      {selectedPath && <PathDetail path={selectedPath} issuer={issuer} />}
    </PageSection>
  );
}

/** "Learning resources": outside links, each saying what kind of thing it opens. */
export function LearningResourcesSection({ resources }) {
  return (
    <PageSection title="Learning resources" className="mb-16">
      <div className="hub-cards hub-cards-guide" data-columns="3">
        {resources.map((resource) => (
          <a
            key={resource.id}
            href={resource.url}
            target="_blank"
            rel="noopener noreferrer"
            className="hub-card hub-card-guide"
          >
            <h3 className="type-card-title">{resource.title}</h3>
            <p>{resource.description}</p>
            <span className="hub-card-parts flex items-center gap-2">
              {resource.type}
              <OpenInNewIcon />
            </span>
          </a>
        ))}
      </div>
    </PageSection>
  );
}
