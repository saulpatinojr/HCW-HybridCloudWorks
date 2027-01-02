/**
 * Individual Agent Pack detail page, `/tools/agent-packs/:packId`.
 *
 * Shows the pack's APM install command, supported targets, curated interactive
 * file explorer (`AgentPackExplorer`), and links to the complete GitHub source
 * and release archive.
 */
import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useParams } from 'react-router';
import { Check, Copy, ExternalLink, Terminal } from 'lucide-react';
import PageIntro from '@/components/shared/PageIntro';
import AgentPackExplorer from '@/components/tools/AgentPackExplorer';
import { getAgentPackSummary, loadAgentPackDetail } from '@/data/agent-packs';

const SITE_ORIGIN = 'https://hybridcloudworks.com';

export default function AgentPackDetailPage() {
  const { packId } = useParams();
  const summary = getAgentPackSummary(packId);
  const [loaded, setLoaded] = useState(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    let active = true;
    loadAgentPackDetail(packId).then((data) => {
      if (!active) return;
      setLoaded({ slug: packId, data });
    });
    return () => {
      active = false;
    };
  }, [packId]);

  const detail = loaded?.slug === packId ? loaded.data : null;
  const loading = Boolean(summary) && loaded?.slug !== packId;

  if (!summary) {
    return (
      <div className="page-shell">
        <Helmet>
          <title>Pack not found | Hybrid Cloud Works</title>
        </Helmet>
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
          <h1 className="type-section-title text-ink">Agent pack not found</h1>
          <p className="m-0 text-sm text-ink-2">
            That pack slug is not in the current catalog. Return to the Agent Packs catalog to
            browse available packs.
          </p>
          <Link
            to="/tools/agent-packs"
            className="w-fit rounded-btn bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Back to Agent Packs
          </Link>
        </div>
      </div>
    );
  }

  async function handleCopyInstall() {
    try {
      await navigator.clipboard.writeText(summary.apmInstall);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      setCopiedCmd(false);
    }
  }

  return (
    <div className="page-shell">
      <Helmet>
        <title>{`${summary.title} | Agent Packs | Hybrid Cloud Works`}</title>
        <meta name="description" content={summary.description} />
        <link rel="canonical" href={`${SITE_ORIGIN}/tools/agent-packs/${summary.slug}`} />
      </Helmet>

      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
            <Link to="/tools" className="font-semibold text-ink-2 hover:text-ink hover:underline">
              Tools
            </Link>
            <span className="text-ink-2" aria-hidden="true">
              /
            </span>
            <Link
              to="/tools/agent-packs"
              className="font-semibold text-ink-2 hover:text-ink hover:underline"
            >
              Agent Packs
            </Link>
          </nav>

          <PageIntro title={summary.title} subtitle={summary.description} />

          {/* Quick APM install command bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-low p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Terminal className="h-4 w-4 shrink-0 text-ink-2" aria-hidden="true" />
              <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-ink sm:text-sm">
                {summary.apmInstall}
              </code>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleCopyInstall}
                className="inline-flex items-center gap-2 rounded-btn bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy install
                  </>
                )}
              </button>
              <a
                href={summary.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-btn border border-border bg-card px-3 py-2 text-xs font-semibold text-ink hover:bg-soft hover:text-on-soft"
              >
                <span>GitHub</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Pack stats strip */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <span className="rounded-full bg-soft px-3 py-1 font-mono font-semibold text-on-soft">
              v{summary.version}
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1">
              {summary.counts.agents} {summary.counts.agents === 1 ? 'agent' : 'agents'}
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1">
              {summary.counts.skills} {summary.counts.skills === 1 ? 'skill' : 'skills'}
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1">
              {summary.counts.instructions}{' '}
              {summary.counts.instructions === 1 ? 'instruction' : 'instructions'}
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1">
              {summary.counts.prompts} {summary.counts.prompts === 1 ? 'prompt' : 'prompts'}
            </span>
          </div>
        </div>

        {/* Interactive curated file explorer */}
        {loading ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-ink-2">
            Loading pack files...
          </div>
        ) : (
          <AgentPackExplorer key={detail?.slug ?? packId} pack={detail} />
        )}

        {/* Full skill list when a pack has more skills than the curated preview */}
        {detail && detail.allSkillNames && detail.allSkillNames.length > 0 && (
          <section
            aria-labelledby="all-skills-heading"
            className="flex flex-col gap-3 rounded-xl border border-border bg-low p-6"
          >
            <h2 id="all-skills-heading" className="type-card-title text-ink">
              All {detail.allSkillNames.length} skills included in this pack
            </h2>
            <p className="m-0 text-sm text-ink-2">
              The file explorer above shows a curated subset so you can review the pack’s structure
              quickly. Installing the pack includes every skill below:
            </p>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {detail.allSkillNames.map((skillName) => (
                <li
                  key={skillName}
                  className="rounded-md border border-border bg-card px-3 py-1 font-mono text-xs text-ink"
                >
                  {skillName}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
