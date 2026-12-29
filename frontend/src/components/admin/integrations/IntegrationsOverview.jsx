/**
 * Overview tab — every service on one compact grid, worst first (#570).
 *
 * A tile's status comes from three things: the lights of the keys it uses
 * (from `cms/secrets`, read by this tab), this session's test of it, if any,
 * and otherwise the persisted record of its last test (`cms/integration-status`,
 * ADR 0033), so a service that failed yesterday is still first this morning.
 * A broken service sorts first, then one nobody has set up, so the tile to
 * look at is the top-left one.
 *
 * "Test all" runs each service's own test, one after another — never in
 * parallel — so it sends each provider the single request its card's beaker
 * would. YouTube is left out because its test spends quota; its tile says so.
 * The results are the page's (useServiceTests), so they are still there on the
 * Services tab, each with the time it ran, and each is recorded for next time.
 */

import RecordLink from '@/components/admin/shared/RecordLink';
import { serviceCardHref } from '@/lib/itemLinks';
import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { FlaskConical, Loader2, RefreshCw } from 'lucide-react';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { getSessionizeSpeakerId } from '@/lib/adminSettings';
import { sortByStatus, SERVICE_STATUS } from './integrationView';
import { SERVICES } from './serviceRegistry';
import { relativeTime } from './StateDot';
import useServiceCards, { effectiveResult } from './useServiceCards';
import { KeyStatusNotices } from './TabNotice';
import ServiceMark from '@/components/admin/integrations/ServiceMark';
import { organisationAccent } from '@/lib/organisationLogos';

/** Sessionize takes its speaker id; every other test takes nothing. */
export const testArgFor = (service) =>
  service.setting === 'sessionizeSpeakerId' ? getSessionizeSpeakerId() : undefined;

// effectiveResult lives in useServiceCards.js now (shared with the Directory);
// re-exported so this module's callers and tests keep their import.
export { effectiveResult };

function StatusLine({ status, result, testing }) {
  const presentation = SERVICE_STATUS[status];
  if (testing) {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Testing…
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span data-testid="service-status">
        <StatusBadge status={presentation.badge} size="xs" />
      </span>
      {result?.at ? (
        <span className="text-muted-foreground">
          {result.recorded ? 'last tested' : 'tested'} {relativeTime(result.at)}
        </span>
      ) : null}
    </span>
  );
}

function ServiceTile({ service, result, testing, onOpen }) {
  const accent = organisationAccent(service.id, 'org-card');
  return (
    <Card
      className={`h-full p-4 md:p-6 ${accent.className}`}
      style={accent.style}
      data-service={service.id}
    >
      <div className="flex items-start gap-2">
        <ServiceMark service={service} size="xs" iconClassName="h-4 w-4" />
        <div className="min-w-0 flex-1 space-y-1">
          <RecordLink
            href={serviceCardHref(service)}
            onOpen={onOpen ? () => onOpen(service) : undefined}
            className="inline-block text-sm font-semibold"
            title={`Open ${service.name}'s card on the Services tab`}
          >
            {service.name}
          </RecordLink>
          <div>
            <StatusLine status={service.status} result={result} testing={testing} />
          </div>
          {result?.ok === false ? (
            <p className="wrap-break-word text-sm text-destructive">{result.message}</p>
          ) : null}
          {service.skipInTestAll ? (
            <p className="text-sm text-muted-foreground">
              Not in Test all. {service.skipInTestAll}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export default function IntegrationsOverview({ tests, onOpenService }) {
  const { serviceCards, results, data, loading, error, reload } = useServiceCards(tests);
  const tiles = sortByStatus(serviceCards, results);
  const testable = SERVICES.filter((service) => service.test && !service.skipInTestAll);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* What the list is and what Test all does is one press away (#1951). */}
        <SectionHeading as="h2" className="text-lg" title="Every service">
          Every service, with the ones in trouble or not set up first. Test all asks each of the{' '}
          {testable.length} services that can be tested, one after another. Each result is saved, so
          it is still here when you come back.
        </SectionHeading>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={reload}>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => tests.runAll(SERVICES, testArgFor)}
            disabled={tests.runningAll}
          >
            {tests.runningAll ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FlaskConical className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            {tests.runningAll ? 'Testing…' : 'Test all'}
          </Button>
        </div>
      </div>

      {/* A state, not an explanation: it stays on the page while it is true. */}
      {tests.persistedState === 'failed' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Earlier results could not be read this time. You see only the tests from this visit.
        </p>
      ) : null}

      <KeyStatusNotices
        loading={loading}
        data={data}
        error={error}
        onRetry={reload}
        fallback="a status with no recorded test may be incomplete"
      />

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Services">
        {tiles.map((service) => (
          <li key={service.id} className="min-w-0">
            <ServiceTile
              service={service}
              result={results[service.id]}
              testing={tests.testing.has(service.id)}
              onOpen={onOpenService}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
