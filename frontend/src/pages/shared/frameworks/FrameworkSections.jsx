/**
 * The framework explorer's sections: the map of a framework's concepts, the
 * picked concepts side by side, and the architecture recommendation. Split
 * out of FrameworksPage.jsx, which only arranges them.
 *
 * ONLY WHAT THE RECORD HOLDS IS SHOWN. A concept with no summary shows its
 * name alone, and a framework with no recommendation and no sources has no
 * recommendation panel. These sections used to fill each gap with a sentence
 * of their own ("coming soon"), which read as the framework's text.
 */
import React from 'react';
import { ExternalLink } from 'lucide-react';

const PANEL = 'rounded-xl border border-border bg-card p-6 md:p-8';

/** A list of source links, each opening in a new tab. */
function SourceLinks({ urls }) {
  return (
    <ul className="m-0 list-none space-y-2 p-0">
      {urls.map((sourceUrl) => (
        <li key={sourceUrl}>
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex min-w-0 items-center gap-2 text-link hover:underline"
          >
            <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{sourceUrl}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** One concept on the map, picked or not. */
function ConceptButton({ concept, selected, onToggle }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onToggle(concept.id)}
      className={`rounded-lg p-4 text-left transition-colors ${
        selected ? 'bg-soft text-on-soft' : 'bg-low text-ink-2 hover:bg-mid'
      }`}
    >
      <span className={`block font-semibold ${selected ? '' : 'text-ink'}`}>{concept.label}</span>
      {concept.summary && <span className="mt-1 line-clamp-3 block">{concept.summary}</span>}
    </button>
  );
}

/** The framework's summary, tags and every concept, to pick from. */
export function FrameworkMap({ framework, selectedConceptIds, onToggle }) {
  const tags = framework.tags || [];
  return (
    <section className={PANEL}>
      <h2 className="type-section-title text-ink">Framework Map</h2>
      <p className="type-lead mt-3 text-ink-2">{framework.summary}</p>
      {tags.length > 0 && (
        <ul aria-label="Tags" className="m-0 mt-4 flex list-none flex-wrap gap-2 p-0">
          {tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {framework.concepts.map((concept) => (
          <ConceptButton
            key={concept.id}
            concept={concept}
            selected={selectedConceptIds.includes(concept.id)}
            onToggle={onToggle}
          />
        ))}
      </div>
    </section>
  );
}

/** One picked concept in full, with up to four sources. */
function ConceptCard({ concept }) {
  return (
    <section className={PANEL}>
      <h2 className="type-card-title text-ink">{concept.label}</h2>
      {concept.summary && <p className="mt-3 text-ink-2">{concept.summary}</p>}
      {concept.details && <p className="mt-3 text-ink-2">{concept.details}</p>}
      {concept.sources.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-ink">Sources</h3>
          <SourceLinks urls={concept.sources.slice(0, 4)} />
        </div>
      )}
    </section>
  );
}

/** The picked concepts: one column for one, two side by side for two. */
export function ConceptCards({ concepts }) {
  if (concepts.length === 0) return null;
  return (
    <div
      className={`grid gap-4 ${
        concepts.length === 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
      }`}
    >
      {concepts.map((concept) => (
        <ConceptCard key={concept.id} concept={concept} />
      ))}
    </div>
  );
}

/**
 * The architecture recommendation, and up to six of the framework's official
 * sources. Nothing at all when the framework has neither.
 */
export function RecommendationCard({ recommendation, officialSources }) {
  if (!recommendation && officialSources.length === 0) return null;
  return (
    <section className="rounded-xl bg-low p-6 md:p-8">
      <h2 className="type-section-title text-ink">Architecture Recommendation</h2>
      {recommendation && <p className="mt-3 page-text text-ink-2">{recommendation}</p>}
      {officialSources.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-ink">Official Sources</h3>
          <SourceLinks urls={officialSources.slice(0, 6)} />
        </div>
      )}
    </section>
  );
}

/** A plain panel with one line: loading, or that nothing is published yet. */
export function NoticeCard({ children }) {
  return <p className="m-0 rounded-xl bg-low p-8 text-ink-2">{children}</p>;
}
