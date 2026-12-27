import React, { useState, useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { routes } from '@/lib/routeFactory';
import { getFunctionsBase } from '@/lib/functionsBase';
import { fetchPublicContentPage } from '@/lib/publicApi';
import { usePublicData } from '@/hooks/usePublicData';
import { feedCountLabel } from '@/data/providerFeeds';
import MoreLink from '@/components/shared/MoreLink';
import PageSection from '@/components/shared/PageSection';
import ProviderLogo from '@/components/shared/ProviderLogo';
import { WORDMARK_PROVIDERS } from '@/lib/providerLogos';
import PlanDrawing from '@/components/architecture/PlanDrawing';
import CapabilityLinks from '@/components/home/CapabilityLinks';
import LandingZoneStage from '@/components/home/LandingZoneStage';
import ProviderStrip from '@/components/home/ProviderStrip';
import BuiltByBand from '@/components/home/BuiltByBand';
import WorkbenchShowcase from '@/components/home/WorkbenchShowcase';
import ToolsStrip from '@/components/home/ToolsStrip';
import LatestArticles from '@/components/home/LatestArticles';
import {
  BLUEPRINTS_BY_PROVIDER,
  BLUEPRINT_COUNT,
  LATEST_LIMIT,
  blueprintCards,
  toLatestItems,
} from '@/components/home/homeContent';

/*
 * The designs: every reference blueprint the architecture pages show, from
 * homeContent.js. They were ten hand-typed cards once, seven of which opened
 * "Architecture Not Found".
 */
const BLUEPRINT_CARDS = blueprintCards();

/** The three that open the section, each with its plan drawn (PlanDrawing). */
const SHOWN_AS_PLANS = [
  'enterprise-hub-spoke-landing-zone',
  'secure-2-tier-azure',
  'zero-trust-identity-control-plane',
];
const PLANS = SHOWN_AS_PLANS.map((slug) => ({
  ...BLUEPRINTS_BY_PROVIDER.azure.find((blueprint) => blueprint.slug === slug),
  to: `${routes.architectureDesigns('azure')}/${slug}`,
}));

/*
 * "Quick Access Hubs": each provider's news page. A hub's note is how many
 * feeds its news page reads, from `data/providerFeeds.js`, which a test holds
 * to the server's own list. The notes used to be typed here ("24 FEEDS" for
 * Azure's seven, "32" for AWS's three).
 */
export const QUICK_ACCESS_HUBS = Object.freeze([
  { provider: 'azure', label: 'Azure' },
  { provider: 'aws', label: 'AWS' },
  { provider: 'gcp', label: 'Google Cloud (GCP)' },
  { provider: 'terraform', label: 'Terraform' },
  { provider: 'github', label: 'GitHub' },
  { provider: 'finops', label: 'FinOps' },
  { provider: 'vmware', label: 'VMware' },
  { provider: 'ansible', label: 'Ansible' },
  // #777: Docker's news page reads Docker's blog feed.
  { provider: 'docker', label: 'Docker' },
]);

/*
 * Platform Health: one row per status the server checks
 * (functions/src/lib/platform-health.js), each linking to the page where that
 * provider publishes the same status. The links used to open an unofficial
 * AWS feed and Azure's products-by-region table, and the last row said
 * "GitHub Actions" over GitHub's overall status indicator.
 */
export const STATUS_SOURCES = Object.freeze([
  {
    key: 'aws',
    label: 'Amazon Web Services',
    href: 'https://health.aws.amazon.com/health/status',
  },
  { key: 'azure', label: 'Microsoft Azure', href: 'https://azure.status.microsoft/en-us/status' },
  { key: 'gcp', label: 'Google Cloud', href: 'https://status.cloud.google.com/' },
  { key: 'github', label: 'GitHub', href: 'https://www.githubstatus.com/' },
]);

const statusesAll = (status) =>
  Object.fromEntries(STATUS_SOURCES.map((source) => [source.key, status]));

/** The small timestamp under "Platform Health". A token, so it holds contrast in both themes. */
export const HEALTH_TIMESTAMP_CLASS = 'text-sm text-muted-foreground';

/*
 * Light-mode badge text is the -800 shade, the same pairing the site's other
 * status badges use (CertStatusBadge, ProviderBlogPage). The -600 shades read
 * 3.41:1 (OPERATIONAL) and 3.03:1 (REGIONAL IMPACT) on their tints under axe
 * on 2026-09-29, once the panel showed real statuses instead of UNKNOWN.
 */
export const getHealthBadgeClass = (status) => {
  if (status === 'DEGRADED' || status === 'REGIONAL IMPACT') {
    return 'bg-warn-soft text-warn';
  }
  if (status === 'OPERATIONAL') {
    return 'bg-ok-soft text-ok';
  }
  return 'text-ink-2 bg-mid';
};

/** The server's status codes, in words. */
const STATUS_WORDS = {
  OPERATIONAL: 'Operational',
  DEGRADED: 'Degraded',
  'REGIONAL IMPACT': 'Regional impact',
  CHECKING: 'Checking',
  UNKNOWN: 'Unknown',
};

// Don't call a deployed backend from a developer's machine — the health widget
// is decorative, and a cross-origin call from localhost fails on CORS anyway.
// This used to test the base for 'cloudfunctions.net'; that literal became
// unreachable when the GCP base URL was retired (T-101), so the check
// is now expressed against origin rather than against one specific host.
const shouldFetchPlatformHealth = (functionsBase) => {
  if (!functionsBase) return false;
  if (typeof window === 'undefined') return true;

  const isLocalOrigin = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (!isLocalOrigin) return true;

  // A relative base ('/api') is served by whatever is answering locally.
  if (!/^https?:\/\//i.test(functionsBase)) return true;
  return new URL(functionsBase).origin === window.location.origin;
};

/** The clock time a status was checked, from the server's `checkedAt` when it sent one. */
const checkedAtLabel = (checkedAt) => {
  const ms = Date.parse(checkedAt);
  const at = Number.isFinite(ms) ? new Date(ms) : new Date();
  return `Checked at ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

function PlatformHealth({ statuses, checked }) {
  return (
    <div className="rounded-xl border bg-card p-6">
      <h3 className="type-card-title">Platform Health</h3>
      <p className={HEALTH_TIMESTAMP_CLASS} data-testid="health-checked-at">
        {checked}
      </p>
      <ul className="mt-3">
        {STATUS_SOURCES.map((source) => (
          <li key={source.key} className="border-t first:border-t-0">
            <a
              href={source.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-between gap-3 py-2 text-ink no-underline hover:underline hover:underline-offset-4"
            >
              {source.label}
              <span
                className={`shrink-0 rounded-sm px-2 py-0.5 text-sm font-semibold ${getHealthBadgeClass(statuses[source.key])}`}
              >
                {STATUS_WORDS[statuses[source.key]] ?? statuses[source.key]}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Each provider's news page, which is the site's release wire. */
function ReleaseWire() {
  return (
    <div className="rounded-xl border bg-card p-6">
      <h3 className="type-card-title">Quick Access Hubs</h3>
      <p className="text-sm text-ink-2">The release wire, one news page for each platform.</p>
      <ul className="mt-3">
        {QUICK_ACCESS_HUBS.map((hub) => (
          <li key={hub.provider} className="border-t first:border-t-0">
            <Link
              to={routes.rss(hub.provider)}
              className="flex min-h-11 items-center gap-3 py-2 text-ink no-underline hover:underline hover:underline-offset-4"
            >
              <span className="flex w-10 shrink-0 justify-center">
                <ProviderLogo
                  provider={hub.provider}
                  loading="lazy"
                  decoding="async"
                  className={
                    WORDMARK_PROVIDERS.has(hub.provider)
                      ? 'h-2.5 w-auto object-contain'
                      : 'h-6 w-auto object-contain'
                  }
                />
              </span>
              <span className="flex-1">{hub.label}</span>
              <span className="shrink-0 text-sm text-ink-2">{feedCountLabel(hub.provider)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The designs: three as plans, then every one of them in a row that scrolls. */
function Designs() {
  const [first, ...others] = PLANS;
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Link
          to={first.to}
          className="group flex flex-col rounded-xl border bg-card p-3 pb-6 text-ink no-underline lg:row-span-2"
        >
          <PlanDrawing slug={first.slug} title={first.title} />
          <span className="type-card-title mt-4 px-3 group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
            {first.title}
          </span>
          <span className="mt-2 max-w-[65ch] px-3 text-ink-2">{first.description}</span>
        </Link>
        {others.map((design) => (
          <Link
            key={design.slug}
            to={design.to}
            className="group flex flex-col rounded-xl border bg-card p-3 pb-6 text-ink no-underline"
          >
            <PlanDrawing slug={design.slug} title={design.title} smallOnly />
            <span className="type-card-title mt-4 px-3 group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
              {design.title}
            </span>
          </Link>
        ))}
      </div>
      <h3 className="type-card-title mt-10 mb-3">{`All ${BLUEPRINT_COUNT}, by platform`}</h3>
      <div className="home-designs-row" data-testid="blueprint-carousel">
        {BLUEPRINT_CARDS.map((design) => (
          <Link key={design.key} to={design.to}>
            <ProviderLogo
              provider={design.provider}
              alt={`${design.provider} logo`}
              loading="lazy"
              decoding="async"
              className={`${WORDMARK_PROVIDERS.has(design.provider) ? 'h-3' : 'h-6'} w-auto self-start object-contain`}
            />
            <b className="mt-3 mb-2 font-semibold">{design.title}</b>
            <span className="mt-auto text-sm text-ink-2">{design.category}</span>
          </Link>
        ))}
      </div>
    </>
  );
}

export default function HomePage() {
  const [healthStatuses, setHealthStatuses] = useState(() => statusesAll('CHECKING'));
  const [lastVerified, setLastVerified] = useState('Syncing...');

  // The latest published articles, and the article count in the hero, from
  // one request (homeContent.js says where every number here comes from).
  const {
    data: latestPage,
    loading: latestLoading,
    error: latestError,
  } = usePublicData(() => fetchPublicContentPage({ limit: LATEST_LIMIT }), 'home:latest');
  const latestItems = useMemo(() => toLatestItems(latestPage?.items), [latestPage]);
  const articleTotal = Number.isInteger(latestPage?.total) ? latestPage.total : null;

  useEffect(() => {
    const fetchHealth = async () => {
      const functionsBase = getFunctionsBase();
      // Nothing was checked, so nothing may still say CHECKING.
      const unavailable = () => {
        setHealthStatuses(statusesAll('UNKNOWN'));
        setLastVerified('Health check unavailable');
      };

      if (!shouldFetchPlatformHealth(functionsBase)) {
        unavailable();
        return;
      }

      try {
        const res = await fetch(`${functionsBase}/public/platform-health`, {
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data?.ok || !data.statuses) throw new Error('Invalid health response');

        setHealthStatuses(
          Object.fromEntries(
            STATUS_SOURCES.map(({ key }) => [key, data.statuses[key] || 'UNKNOWN'])
          )
        );
        // The server caches its checks for minutes, so the time it checked is
        // the true one; the time this page asked is not.
        setLastVerified(checkedAtLabel(data.checkedAt));
      } catch {
        unavailable();
      }
    };

    fetchHealth();
    const interval = setInterval(fetchHealth, 3600000); // Check every hour
    return () => clearInterval(interval);
  }, []);

  // Shown while the count loads, and dropped if it cannot be had: a tile
  // without a number is better than a number nobody measured.
  const showArticleTile = articleTotal !== null || (latestLoading && !latestError);
  return (
    <div className="page-shell page-sections text-foreground">
      <Helmet>
        <title>Hybrid Cloud Works | Multi-Cloud Architecture Command Center</title>
      </Helmet>

      <section>
        <div className="home-hero">
          <div>
            <h1 className="type-display text-balance">
              Multi-cloud architecture, engineered to ship.
            </h1>
            <p className="type-lead mt-4 text-ink-2">
              Hybrid Cloud Works is a centralized platform for designing, documenting, and
              operationalizing multi-cloud architectures across AWS, Azure, GCP, and FinOps: curated
              reference designs, deployment blueprints, compliance checklists, and automation tools
              for cloud architects and engineers.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/tools/landing-zone">Open the Landing Zone Builder</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <a href="#hubs">Browse all hubs</a>
              </Button>
            </div>
          </div>
          <LandingZoneStage />
        </div>

        {/* Counted, not typed: homeContent.js says where each number comes from. */}
        <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-4 text-ink-2">
          <dl className="m-0 flex gap-8" data-testid="home-stats">
            <div className="flex items-baseline gap-2">
              <dd className="m-0 text-2xl font-semibold text-ink">{BLUEPRINT_COUNT}</dd>
              <dt>Blueprints</dt>
            </div>
            {showArticleTile && (
              <div className="flex items-baseline gap-2">
                <dd className="m-0 text-2xl font-semibold text-ink">{articleTotal ?? '…'}</dd>
                <dt>Articles</dt>
              </div>
            )}
          </dl>
          <ul className="flex flex-wrap gap-2" data-testid="capability-badges">
            {['Terraform AVM Generator', 'Ephemeral Container Labs', 'FOCUS 1.4 FinOps'].map(
              (name) => (
                <li key={name} className="rounded-small bg-soft px-3 py-1 text-sm text-on-soft">
                  {name}
                </li>
              )
            )}
          </ul>
        </div>
      </section>

      <PageSection title="Pick your platform" id="hubs">
        <ProviderStrip />
      </PageSection>

      <ToolsStrip />

      <PageSection
        title="Designs you can deploy"
        id="designs"
        actions={<MoreLink to={routes.architectureDesigns('azure')}>Azure designs</MoreLink>}
      >
        <Designs />
      </PageSection>

      <WorkbenchShowcase />

      <PageSection title="Build. Learn. Scale.">
        <CapabilityLinks />
      </PageSection>

      <PageSection title="Articles & Release Wire" id="articles">
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <h3 className="type-card-title mb-3">Latest Articles</h3>
            <LatestArticles items={latestItems} loading={latestLoading} error={latestError} />
          </div>
          <aside className="flex flex-col gap-6 lg:col-span-4" aria-label="Status and news">
            <PlatformHealth statuses={healthStatuses} checked={lastVerified} />
            <ReleaseWire />
          </aside>
        </div>
      </PageSection>

      {/* Who is behind the site, with the ways to the About and Speaking pages */}
      <BuiltByBand />
    </div>
  );
}
