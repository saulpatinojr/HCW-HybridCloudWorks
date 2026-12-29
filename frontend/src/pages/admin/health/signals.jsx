/**
 * What is true now — the estate reporting on itself.
 *
 * Everything here comes from one authenticated read of `getOpsHealthSnapshot`.
 * Nothing in this file asks a question; it renders answers the platform has
 * already written down, from timers and schedulers that ran without anyone
 * watching. That is the distinction the Health page is organised around, and
 * it is why the probes live in a different file: those need the admin's own
 * session and only exist while someone is pressing the button.
 *
 * The one action here is the alert workflow — acknowledge, judge, reopen —
 * because an alert is a live signal you answer in place, not a check you run.
 *
 * Every card here is built like a probe card (#1010): a header with the title
 * and the card's status in the top-right slot (StatusSlot.jsx), a body, and a
 * footer pinned to the bottom with when the block was read. Cards in one row
 * are the same height.
 */

import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import InfoCard from '@/components/admin/shared/InfoCard';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { toneClasses, worstStatus } from '@/lib/status';
import { AlertTriangle, Workflow } from 'lucide-react';
import {
  nightlyExportVerdict,
  scheduledPublishingVerdict,
  unresolvedSplit,
} from './probeEvaluators';
import ResolveBox from './ResolveBox';
import { publishingGuides, readinessGuides, signalGuides } from './resolveGuides';
import {
  CardRow,
  CheckedFooter,
  formatHours,
  formatTimestamp,
  getAlertStatus,
  getBadgeVariantByCount,
  getDigestDocLabel,
  SignalCardHeader,
  alertAgeStatus,
  stagedAgeStatus,
} from './signalParts';

// The shared parts and two cards live in their own modules; callers read them from here.
export {
  ALERT_FILTERS,
  CheckedFooter,
  formatTimestamp,
  getAlertActionLabel,
  getAlertStatus,
} from './signalParts';
export { ContentAgentCard } from './ContentAgentCard';
export { WorkflowAlertsCard } from './WorkflowAlertsCard';

/** The one word for the runtime-configuration readiness (ADR 0033, lib/status.js). */
export function readinessStatus(readiness) {
  if (!readiness) return 'unknown';
  if (readiness.functionsConfigured) return 'healthy';
  // An unresolved Key Vault reference, or a configuration stamp that never
  // arrived: the worker answered, with the wrong settings. Critical.
  return 'critical';
}

/**
 * A figure's colour: the tone when the count is above zero, and plain ink
 * when it is zero. A zero is not a state, so it has no colour.
 */
const countTone = (count, tone) => ((Number(count) || 0) > 0 ? toneClasses(tone).text : '');

/** A count that is fine at zero and worth a look above it. */
export const countStatus = (count, above = 'degraded') =>
  (Number(count) || 0) > 0 ? above : 'healthy';

/**
 * The four tiles' words, the publish-failure count and the day's jobs, worst
 * first: the card's status. A jobs read that failed is degraded, not unknown:
 * worstStatus lets unknown count only when nothing else is known, so an
 * unknown here would hide behind the healthy tiles and the header would say
 * Healthy over a body that says it could not count (#1491).
 */
export function signalsStatus(signals) {
  const jobsUnreadable = Boolean(signals?.failedJobsUnavailable || signals?.jobs24h?.unavailable);
  return worstStatus([
    countStatus(signals?.queueBreachCount),
    stagedAgeStatus(signals?.oldestStagedHours),
    alertAgeStatus(signals?.openAlertAgeHours),
    countStatus(signals?.orphanedGeneratedImages),
    countStatus(signals?.publishFailureCount),
    countStatus((signals?.failedJobs || []).length),
    countStatus(signals?.jobs24h?.failed),
    jobsUnreadable ? 'degraded' : 'healthy',
  ]);
}

/**
 * The Workflow Alerts card's status over every alert, not the filtered few:
 * nothing open is healthy, an open critical alert is critical, anything else
 * open is worth a look.
 */
export function alertsStatus(alerts) {
  const open = (alerts ?? []).filter((alert) => getAlertStatus(alert) !== 'resolved');
  if (open.length === 0) return 'healthy';
  return open.some((alert) => alert.severity === 'critical') ? 'critical' : 'degraded';
}

function renderPublishingHint(publishingOps) {
  if (!publishingOps) {
    return (
      <p className="text-sm text-muted-foreground pb-1">
        The scheduler records every run here, every 15 minutes, nothing due included. No values
        means no run is recorded in the latest digest — the scheduler is off or has not run today.
        The Watchdog rows below still report overdue items.
      </p>
    );
  }
  // All zeros reads like a broken card. It is the scheduler's own ledger: it
  // counts items in Approved whose publish time has come, and nothing else.
  // Drafts, reviews, Koda's work and background jobs are on other cards (#1491).
  // Only a run that completed can say nothing was due: a run that broke
  // records zeros too (scheduled-publish.js), and those zeros say nothing.
  const ranClean = publishingOps.status !== 'failed' && !publishingOps.error;
  if (ranClean && !publishingOps.due && !publishingOps.failed) {
    return (
      <p className="text-sm text-muted-foreground pb-1" data-testid="publishing-nothing-due">
        Nothing was due: these counts belong to the scheduler alone, items in Approved with a
        publish time that has come. Drafts, reviews and background jobs are counted on the other
        cards.
      </p>
    );
  }
  return null;
}

/** The badge for the scheduler's one-word run status (scheduled-publish.js publishingStatus). */
const RUN_STATUS_VARIANT = Object.freeze({
  success: 'secondary',
  degraded: 'outline',
  failed: 'destructive',
});

/** The scheduler's own word for its last run, and the sentence it recorded when the run broke. */
function renderPublishingRun(publishingOps) {
  if (!publishingOps?.status && !publishingOps?.error) return null;
  const status = String(publishingOps.status || '');
  const variant = RUN_STATUS_VARIANT[status] || 'outline';
  return (
    <div className="space-y-1" data-testid="publishing-run">
      <div className="flex items-center justify-between">
        <span>Last run</span>
        <Badge variant={variant}>{status || 'not recorded'}</Badge>
      </div>
      {publishingOps.error ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
          {publishingOps.error}
        </p>
      ) : null}
    </div>
  );
}

/** The reason an expected name is unresolved, from the snapshot. */
const reasonOf = (readiness, name) =>
  (readiness.expectedUnresolved || []).find((entry) => entry?.name === name)?.reason || '';

/**
 * Unresolved Key Vault references in two rows (#1512): the ones nobody meant,
 * counted as a fault, then the ones unresolved on purpose (on the list the
 * nightly monitor reads), named with their reason and not counted as a fault.
 * The expected row is left out when there are none.
 */
function UnresolvedRows({ readiness }) {
  const { expected, unexpected } = unresolvedSplit(readiness);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span>Unresolved, not expected</span>
        <span className="flex items-center gap-2 text-right text-sm">
          {unexpected.length ? (
            <span className="font-mono text-muted-foreground">{unexpected.join(', ')}</span>
          ) : null}
          <Badge
            variant={unexpected.length ? 'destructive' : 'secondary'}
            data-testid="unresolved-unexpected-count"
          >
            {unexpected.length}
          </Badge>
        </span>
      </div>
      {expected.length ? (
        <div className="space-y-1" data-testid="unresolved-expected">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              Unresolved on purpose
              <InfoCard label="About Unresolved on purpose">
                Each waits on the owner to create or buy it. The nightly monitor reads the same
                list, and any name not on it shows above, in the{' '}
                <strong>Unresolved, not expected</strong> row.
              </InfoCard>
            </span>
            <Badge variant="outline">{expected.length}</Badge>
          </div>
          <ul className="space-y-1 text-sm">
            {expected.map((name) => (
              <li key={name}>
                <span className="font-mono">{name}</span>
                <span className="block text-muted-foreground">{reasonOf(readiness, name)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

export function PipelineReadinessCard({ readiness, digestForDisplay, judge }) {
  return (
    <Card className="flex h-full flex-col">
      <SignalCardHeader title="Pipeline readiness" status={readinessStatus(readiness)} />
      <CardContent className="flex flex-1 flex-col gap-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span>Runtime config</span>
          <span className="text-right text-sm text-muted-foreground">
            {readiness.configGeneration
              ? `${readiness.configGeneration} · ${readiness.configWriter}`
              : 'Generation not reported'}
          </span>
        </div>
        <UnresolvedRows readiness={readiness} />
        <div className="flex items-center justify-between">
          <span>Published entries</span>
          <Badge variant="outline">{readiness.publishedItems}</Badge>
        </div>
        <div className="flex items-center justify-between">
          <span>RSS-sourced entries</span>
          <Badge variant="outline">{readiness.rssSources}</Badge>
        </div>
        <div className="flex items-center justify-between">
          <span>Missing slug signals</span>
          <Badge variant={readiness.missingSlugCount > 0 ? 'destructive' : 'secondary'}>
            {readiness.missingSlugCount}
          </Badge>
        </div>
        <div className="flex items-center justify-between">
          <span>Reviewer digest</span>
          {digestForDisplay?.digestDate ? (
            <span className="text-sm text-right">
              <Badge variant="secondary">{digestForDisplay.digestDate}</Badge>
              <span className="block text-muted-foreground mt-0.5">
                {digestForDisplay.totalQueued ?? '—'} queued ·{' '}
                {digestForDisplay.recentRssCount ?? '—'} RSS
              </span>
            </span>
          ) : (
            <Badge variant="outline">Run digest action to generate</Badge>
          )}
        </div>
        <ResolveBox
          about="Pipeline readiness"
          guides={readinessGuides({ readiness, digest: digestForDisplay }, judge)}
        />
        <CheckedFooter at={readiness.lastCheckedAt} />
      </CardContent>
    </Card>
  );
}

/** The six counters the publishing card shows, zero where a block is absent. */
export function publishingMetrics(publishingOps, publishingWatchdog) {
  return {
    due: publishingOps?.due || 0,
    published: publishingOps?.published || 0,
    skipped: publishingOps?.skipped || 0,
    failed: publishingOps?.failed || 0,
    overdue: publishingWatchdog?.overdueScheduledCount || 0,
    stagedTooLong: publishingWatchdog?.stagedTooLongCount || 0,
    stagedTooLongBounded: Boolean(publishingWatchdog?.stagedTooLongBounded),
  };
}

export function PublishingOpsCard({ publishingOps, publishingWatchdog, digestForDisplay, judge }) {
  const metrics = publishingMetrics(publishingOps, publishingWatchdog);
  // The same verdict as the Scheduled publishing probe on Checks, so the two
  // never disagree about the scheduler.
  const verdict = scheduledPublishingVerdict(
    { publishingOps, publishingWatchdog },
    digestForDisplay?.lastCheckedAt ?? null
  );

  return (
    <Card className="flex h-full flex-col">
      <SignalCardHeader
        icon={<Workflow className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
        title="Publishing operations"
        status={verdict.status}
      />
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        {renderPublishingHint(publishingOps)}
        {renderPublishingRun(publishingOps)}
        <p className="text-sm text-muted-foreground" data-testid="scheduler-verdict">
          {verdict.summary}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Due</p>
            <p className="text-xl font-semibold">{metrics.due}</p>
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Published</p>
            <p className={`text-xl font-semibold ${countTone(metrics.published, 'ok')}`}>
              {metrics.published}
            </p>
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Skipped</p>
            <p className={`text-xl font-semibold ${countTone(metrics.skipped, 'warn')}`}>
              {metrics.skipped}
            </p>
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Failed</p>
            <p className={`text-xl font-semibold ${countTone(metrics.failed, 'bad')}`}>
              {metrics.failed}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span>Overdue scheduled</span>
          <Badge variant={getBadgeVariantByCount(metrics.overdue, 'destructive')}>
            {metrics.overdue}
          </Badge>
        </div>
        <div className="flex items-center justify-between">
          <span title="Marked published but not live, with no schedule, for more than six hours (the watchdog's count)">
            Published, Not Live (6 h+)
          </span>
          <Badge
            variant={getBadgeVariantByCount(metrics.stagedTooLong, 'outline')}
            data-testid="published-not-live-count"
          >
            {metrics.stagedTooLong}
            {metrics.stagedTooLongBounded ? '+' : ''}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {/* publishingOps.lastRunAt is written by every scheduler run (#1010);
              publishingWatchdog.lastRunAt (every 6h) stands in while none is
              recorded in this digest. */}
          Last activity:{' '}
          {formatTimestamp(publishingOps?.lastRunAt || publishingWatchdog?.lastRunAt)}
          {getDigestDocLabel(digestForDisplay?.digestDate)}
        </p>
        <ResolveBox
          about="Publishing operations"
          guides={publishingGuides({ publishingWatchdog }, judge)}
        />
        <CheckedFooter at={digestForDisplay?.lastCheckedAt} />
      </CardContent>
    </Card>
  );
}

/** The last day's platform jobs by status (#1491), or the fact that they could not be counted. */
function JobsStrip({ jobs }) {
  if (jobs.unavailable) {
    return (
      <p className="text-sm text-warn" data-testid="jobs-unavailable">
        The jobs container did not answer, so the jobs of the last day could not be counted.
      </p>
    );
  }
  const tiles = [
    ['Queued', jobs.queued, 'healthy'],
    ['Running', jobs.running, 'healthy'],
    ['Succeeded', jobs.succeeded, 'healthy'],
    ['Failed', jobs.failed, countStatus(jobs.failed)],
  ];
  return (
    <div className="space-y-2" data-testid="jobs-24h">
      <div className="flex items-center justify-between">
        <span className="font-medium">Platform jobs, last 24 h</span>
        <Badge variant="outline">{jobs.total || 0} total</Badge>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {tiles.map(([label, count, status]) => (
          <div key={label} className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">{label}</p>
            <p className="text-xl font-semibold">{count || 0}</p>
            <StatusBadge system={status} size="xs" />
          </div>
        ))}
      </div>
      {jobs.other ? (
        <p className="text-sm text-muted-foreground">
          {jobs.other} in other states (cancelled or unknown).
        </p>
      ) : null}
    </div>
  );
}

/**
 * Last night's Cosmos export, from the snapshot's `backups` block (#1409):
 * the newest completed run, when it finished, how many containers it holds,
 * whether every authored container is in it, and brain_records on its own
 * with its partition key. The same verdict as the Nightly export probe on
 * Checks. Names and counts only; a snapshot without the block (one written
 * before this section existed) gets the verdict sentence and nothing that
 * would read as a finding.
 */
function NightlyExportSection({ backups }) {
  const verdict = nightlyExportVerdict(backups);
  const last = backups?.lastCompleted || null;
  const missing = last?.authored?.missing || [];
  const watched = last?.watched || null;
  return (
    <div className="space-y-2 pt-2 border-t" data-testid="nightly-export">
      <div className="flex items-center justify-between">
        <span className="font-medium">Nightly export</span>
        <StatusBadge system={verdict.status} size="xs" />
      </div>
      <p className="text-sm text-muted-foreground" data-testid="nightly-export-summary">
        {verdict.summary}
      </p>
      {last ? (
        <>
          <CardRow label="Last completed run">
            <Badge variant="outline" data-testid="nightly-export-run">
              {last.mode}/{last.runId}
            </Badge>
          </CardRow>
          <CardRow label="Finished">
            <Badge variant="outline">{formatTimestamp(last.completedAt)}</Badge>
          </CardRow>
          <CardRow label="Containers in the run">
            <Badge variant="outline">
              {last.containerCount}
              {Number.isFinite(last.expectedCount) ? ` of ${last.expectedCount} planned` : ''}
            </Badge>
          </CardRow>
          <CardRow label="Authored containers">
            <Badge
              variant={missing.length ? 'destructive' : 'secondary'}
              data-testid="nightly-export-authored"
            >
              {last.authored?.present ?? 0} of {last.authored?.expected ?? 0}
            </Badge>
          </CardRow>
          {missing.length ? (
            <p className="text-xs text-destructive font-mono" data-testid="nightly-export-missing">
              Missing: {missing.join(', ')}
            </p>
          ) : null}
          {watched ? (
            <CardRow label={`${watched.container} (partition key ${watched.partitionKey})`}>
              <Badge
                variant={watched.present ? 'secondary' : 'destructive'}
                data-testid="nightly-export-watched"
              >
                {watched.present ? `${watched.docs ?? 0} records` : 'not in the run'}
              </Badge>
            </CardRow>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * The export's word for the card header. An unreadable block is degraded
 * there, not unknown, for the reason the jobs read is (signalsStatus): the
 * header's worstStatus lets unknown count only when nothing else is known,
 * so it would say Healthy over a section that says the export could not be
 * read. A snapshot with no block at all (one written before the block
 * existed) stays unknown, which the header then ignores: that is not a
 * finding about the export.
 */
export function exportHeaderStatus(backups) {
  if (backups?.unavailable) return 'degraded';
  return nightlyExportVerdict(backups).status;
}

export function OperationalSignalsCard({ signals, backups = null, judge }) {
  return (
    <Card className="flex h-full flex-col">
      <SignalCardHeader
        icon={<AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
        title="Operational signals"
        status={worstStatus([signalsStatus(signals), exportHeaderStatus(backups)])}
      />
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Queue SLA breaches</p>
            <p className="text-xl font-semibold">{signals.queueBreachCount || 0}</p>
            <StatusBadge system={countStatus(signals.queueBreachCount)} size="xs" />
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Oldest waiting to go live</p>
            <p className="text-xl font-semibold" data-testid="oldest-staged-age">
              {signals.oldestStagedHours === null
                ? 'no recorded time'
                : formatHours(signals.oldestStagedHours)}
            </p>
            {Number.isFinite(signals.stagedWaitingCount) ? (
              <p className="text-muted-foreground text-sm" data-testid="staged-waiting-count">
                {signals.stagedWaitingCount} approved or published, not live, not scheduled
              </p>
            ) : null}
            <StatusBadge system={stagedAgeStatus(signals.oldestStagedHours)} size="xs" />
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Open alert age</p>
            <p className="text-xl font-semibold">{formatHours(signals.openAlertAgeHours)}</p>
            <StatusBadge system={alertAgeStatus(signals.openAlertAgeHours)} size="xs" />
          </div>
          <div className="p-4 md:p-6 border rounded-xl">
            <p className="text-muted-foreground text-sm">Orphaned images</p>
            <p className="text-xl font-semibold">{signals.orphanedGeneratedImages || 0}</p>
            <StatusBadge system={countStatus(signals.orphanedGeneratedImages)} size="xs" />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span>Publish failure alerts</span>
          <Badge variant={getBadgeVariantByCount(signals.publishFailureCount || 0, 'destructive')}>
            {signals.publishFailureCount || 0}
          </Badge>
        </div>
        <div className="flex items-center justify-between">
          <span>Last scheduler success</span>
          <Badge variant="outline">{formatTimestamp(signals.lastSchedulerSuccessAt)}</Badge>
        </div>
        {signals?.jobs24h ? <JobsStrip jobs={signals.jobs24h} /> : null}
        <NightlyExportSection backups={backups} />
        {signals?.failedJobsUnavailable ? (
          <p className="text-sm text-warn" data-testid="failed-jobs-unavailable">
            The failed-jobs read did not answer, so no failed job can be listed here. That is not
            the same as none; check again, and the Cosmos DB probe on Checks.
          </p>
        ) : null}
        {(signals?.failedJobs || []).length > 0 && (
          <div className="space-y-2 pt-2 border-t" data-testid="failed-jobs-section">
            <div className="flex items-center justify-between">
              <span className="font-medium text-destructive">Failed platform jobs</span>
              <Badge variant="destructive">{signals.failedJobs.length}</Badge>
            </div>
            <div className="space-y-2">
              {signals.failedJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm"
                  data-testid={`failed-job-${job.id}`}
                >
                  <div className="flex items-center justify-between font-mono font-medium">
                    <span>
                      {job.type} ({job.id})
                    </span>
                    <span className="text-muted-foreground">
                      {formatTimestamp(job.finishedAt || job.createdAt)}
                    </span>
                  </div>
                  {job.error && (
                    <p className="mt-1 font-mono text-xs text-destructive break-all">{job.error}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <ResolveBox
          about="Operational signals"
          guides={signalGuides({ operationalSignals: signals }, judge)}
        />
        <CheckedFooter at={signals.lastCheckedAt} />
      </CardContent>
    </Card>
  );
}
