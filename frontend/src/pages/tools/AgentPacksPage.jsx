/**
 * The Agent Packs catalog page, `/tools/agent-packs`.
 *
 * Lists all curated Agent Packs grouped by domain, with search and category
 * filtering. Clicking any pack opens `/tools/agent-packs/:packId` with its
 * interactive file explorer and APM install instructions.
 */
import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { ArrowRight, ExternalLink, Layers, Search } from 'lucide-react';
import PageIntro from '@/components/shared/PageIntro';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  AGENT_PACK_CATEGORIES,
  AGENT_PACKS,
  AGENT_PACKS_REPO_URL,
} from '@/data/agent-packs';

export const PAGE_TITLE = 'Agent Packs';
export const DESCRIPTION =
  'Browse specialist agent packs, inspect their core agents, instructions and skills in the browser, and install them with APM or download a release archive from GitHub.';

const SITE_ORIGIN = 'https://hybridcloudworks.com';

function PackCard({ pack }) {
  return (
    <li
      data-testid={`agent-pack-card-${pack.slug}`}
      className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-6"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="type-card-title text-ink">
            <Link to={`/tools/agent-packs/${pack.slug}`} className="rounded-sm hover:underline">
              {pack.title}
            </Link>
          </h3>
          <span className="rounded-full bg-soft px-3 py-0.5 font-mono text-xs font-semibold text-on-soft">
            v{pack.version}
          </span>
        </div>

        <p className="m-0 text-sm text-ink-2">{pack.description}</p>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-2">
          <span>
            {pack.counts.agents} {pack.counts.agents === 1 ? 'agent' : 'agents'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {pack.counts.skills} {pack.counts.skills === 1 ? 'skill' : 'skills'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{pack.counts.totalFiles} files total</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to={`/tools/agent-packs/${pack.slug}`}
            aria-label={`Inspect ${pack.title}`}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-fit')}
          >
            Inspect pack
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </li>
  );
}

export default function AgentPacksPage() {
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [query, setQuery] = useState('');

  const filteredPacks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return AGENT_PACKS.filter((pack) => {
      if (selectedCategory !== 'all' && pack.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        pack.title.toLowerCase().includes(q) ||
        pack.description.toLowerCase().includes(q) ||
        pack.slug.toLowerCase().includes(q) ||
        pack.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [selectedCategory, query]);

  const groupedCategories = useMemo(
    () =>
      AGENT_PACK_CATEGORIES.map((category) => ({
        ...category,
        packs: filteredPacks.filter((pack) => pack.category === category.id),
      })).filter((group) => group.packs.length > 0),
    [filteredPacks]
  );

  return (
    <div className="page-shell">
      <Helmet>
        <title>{`${PAGE_TITLE} | Hybrid Cloud Works`}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE_ORIGIN}/tools/agent-packs`} />
      </Helmet>

      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <Link
            to="/tools"
            className="w-fit text-sm font-semibold text-ink-2 hover:text-ink hover:underline"
          >
            ← Back to Tools
          </Link>
          <PageIntro
            title={PAGE_TITLE}
            subtitle="Specialist agents, instructions and modular skills kept as source on GitHub and installed with APM."
          />
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={AGENT_PACKS_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-btn bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <span>View catalog on GitHub</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
            <span className="inline-flex items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
              <Layers className="h-4 w-4" aria-hidden="true" />
              {AGENT_PACKS.length} packs
            </span>
          </div>
        </div>

        {/* Search & category filters */}
        <section
          aria-label="Filter agent packs"
          className="flex flex-col gap-4 rounded-xl border border-border bg-low p-4 md:p-6"
        >
          <div className="relative">
            <label htmlFor="agent-packs-search" className="sr-only">
              Search agent packs
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-2"
              aria-hidden="true"
            />
            <input
              id="agent-packs-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by domain, tool or keyword..."
              className="w-full rounded-md border border-input bg-card py-2 pl-10 pr-4 text-sm text-ink placeholder:text-ink-2"
            />
          </div>

          <div role="group" aria-label="Pack categories" className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              aria-pressed={selectedCategory === 'all'}
              className={cn(
                'rounded-full px-3 py-1 text-sm font-semibold transition-colors',
                selectedCategory === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-ink-2 border border-border hover:text-ink'
              )}
            >
              All ({AGENT_PACKS.length})
            </button>
            {AGENT_PACK_CATEGORIES.map((category) => {
              const count = AGENT_PACKS.filter((p) => p.category === category.id).length;
              const isSelected = selectedCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => setSelectedCategory(category.id)}
                  aria-pressed={isSelected}
                  className={cn(
                    'rounded-full px-3 py-1 text-sm font-semibold transition-colors',
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card text-ink-2 border border-border hover:text-ink'
                  )}
                >
                  {category.label} ({count})
                </button>
              );
            })}
          </div>
        </section>

        {/* Grouped pack cards */}
        {groupedCategories.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-ink-2">
            No agent packs match that filter. Try clearing the search box or switching back to All.
          </div>
        ) : (
          <div className="flex flex-col gap-12">
            {groupedCategories.map((group) => {
              const headingId = `pack-category-${group.id}`;
              return (
                <section key={group.id} aria-labelledby={headingId} className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1">
                    <h2 id={headingId} className="type-section-title text-ink">
                      {group.label}
                    </h2>
                    <p className="m-0 text-sm text-ink-2">{group.description}</p>
                  </div>
                  <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
                    {group.packs.map((pack) => (
                      <PackCard key={pack.slug} pack={pack} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
