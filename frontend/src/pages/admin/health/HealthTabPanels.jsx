import React from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import { PULSE_INTERVAL_MS, describeAge, describeWindow, pulseStatus } from '@/lib/status';
import { ClipboardCopy, HeartPulse, Loader2, RefreshCw } from 'lucide-react';
import {
  OperationalSignalsCard,
  PipelineReadinessCard,
  PublishingOpsCard,
  WorkflowAlertsCard,
  ContentAgentCard,
} from './signals';
import {
  AdminRegistryCard,
  LabsProbeCard,
  ProbeButton,
  SmokeActionsCard,
  TokenClaimsCard,
} from './probes';
import ProbeGrid from './ProbeCards';
import { PROBES } from './probeRegistry';
import SentAlertsCard from './SentAlertsCard';
import ArchiveCard from './ArchiveCard';
import OldArticlesCard from './OldArticlesCard';
import { formatTimestamp } from './signalParts';
import ResolveBox from './ResolveBox';
import { identityGuides, labsGuides, registryGuides } from './resolveGuides';
import GlanceStrip from './GlanceStrip';
import { glanceStates } from './glanceStates';

/**
 * The pulse and the hub's one word, above every tab (#1010). When that word is a problem, the
 * checks that caused it are named under it, each a link to its card on Checks.
 */
export function PulseStrip({ pulse, hub, now, error, causes = [] }) {
  const beat = pulseStatus(pulse, now);
  const every = describeWindow(pulse?.intervalMs ?? PULSE_INTERVAL_MS);
  let line = 'has not reported yet. Results below come from checks run in a browser.';
  if (pulse) {
    const last = describeAge(pulse.lastBeatAt, now) ?? 'at an unknown time';
    line =
      beat === 'offline'
        ? `is late: every ${every}, last beat ${last}. Nothing has re-checked since.`
        : `every ${every}, last beat ${last}.`;
  }
  return (
    <div
      role="group"
      aria-label="Health pulse"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border bg-muted/30 px-4 py-2 text-sm"
    >
      <span className="flex min-w-0 items-center gap-2" data-testid="pulse-line">
        <HeartPulse className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="text-muted-foreground">Pulse</span>
        <StatusBadge system={beat} size="xs" />
        <span className="min-w-0 text-sm text-muted-foreground">
          {line}
          {error ? ` The saved results could not be read again: ${error}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-2" data-testid="hub-status">
        <span className="text-muted-foreground">Hub</span>
        <StatusBadge system={hub} size="xs" />
      </span>
      {causes.length ? (
        <div
          className="flex w-full flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-sm"
          data-testid="hub-causes"
        >
          <span className="text-muted-foreground">
            Because of {causes.length} {causes.length === 1 ? 'check' : 'checks'}, each with its
            fix:
          </span>
          {causes.map((cause) => (
            <Link
              key={cause.id}
              to={cause.to}
              className="font-medium text-primary underline underline-offset-2 hover:no-underline"
            >
              {cause.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The snapshot's loading line or its error, or null once it has landed.
 */
export function SnapshotNotice({ ops }) {
  if (ops.loading) return <TabLoading>Reading the checks…</TabLoading>;
  if (ops.error) return <TabError message={ops.error} onRetry={ops.refresh} />;
  return null;
}

/**
 * A tab's own heading. What the tab is for is one press away, behind the
 * question mark beside it, where a grey paragraph used to open the tab
 * (#1951). `action` is the tab's one button, on the right.
 */
export function TabHeading({ title, action = null, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <SectionHeading as="h2" className="text-lg" title={title}>
        {children}
      </SectionHeading>
      {action}
    </div>
  );
}

const GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-2';

/** The workflow alerts with the outcome of the last action on one; Alerts, and Overview filtered to them. */
function AlertsPanel({ ops, derived, alerts }) {
  return (
    <>
      <div aria-live="polite">
        {alerts.message && <p className="text-sm text-ok">{alerts.message}</p>}
        {alerts.error && <p className="text-sm text-bad">{alerts.error}</p>}
      </div>
      {ops.loaded ? (
        <WorkflowAlertsCard
          alertFilter={alerts.filter}
          setAlertFilter={alerts.setFilter}
          filteredAlerts={derived.filteredAlerts}
          alertActionId={alerts.actionId}
          resolutionNotes={alerts.resolutionNotes}
          setResolutionNotes={alerts.setResolutionNotes}
          handleAlertAction={alerts.handleAction}
          status={derived.alertsStatus}
        />
      ) : (
        <SnapshotNotice ops={ops} />
      )}
    </>
  );
}

const readinessCard = ({ derived, judge }) => (
  <PipelineReadinessCard
    readiness={derived.readiness}
    digestForDisplay={derived.digestForDisplay}
    judge={judge}
  />
);

const publishingCard = ({ derived, judge }) => (
  <PublishingOpsCard
    publishingOps={derived.publishingOps}
    publishingWatchdog={derived.publishingWatchdog}
    digestForDisplay={derived.digestForDisplay}
    judge={judge}
  />
);

const signalsCard = ({ derived, judge }) => (
  <OperationalSignalsCard
    signals={derived.operationalSignals}
    backups={derived.backups}
    judge={judge}
  />
);

/** Cards drawn from the snapshot, or its loading line or error in their place. */
function FromSnapshot({ ops, children }) {
  return ops.loaded ? children : <SnapshotNotice ops={ops} />;
}

/** The check behind the Labs filter: its result is kept, so a reload does not forget it. */
const LABS_CHECK = PROBES.find((probe) => probe.id === 'labs-noop');

/** The saved result the Labs filter speaks from, while this session has not run the probe. */
function LastLabsRun({ labs, last }) {
  if (labs || !last.checkedAt) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="labs-last-run">
      Authenticated probe last run {formatTimestamp(last.checkedAt)}: {last.summary}
    </p>
  );
}

/** What each item of the strip shows when it is the filter (overviewFilter.js holds the list). */
const FILTERED = {
  runtime: (page) => <FromSnapshot ops={page.ops}>{readinessCard(page)}</FromSnapshot>,
  alerts: (page) => <AlertsPanel {...page} />,
  failures: (page) => (
    <FromSnapshot ops={page.ops}>
      <div className={GRID}>
        {publishingCard(page)}
        {signalsCard(page)}
      </div>
    </FromSnapshot>
  ),
  identity: ({ identity, judge }) => (
    <div className={GRID}>
      <TokenClaimsCard
        identity={identity}
        resolveBox={<ResolveBox about="Token claims" guides={identityGuides(judge)} />}
      />
      <AdminRegistryCard
        identity={identity}
        resolveBox={<ResolveBox about="Admin registry" guides={registryGuides(judge)} />}
      />
    </div>
  ),
  labs: ({ probes, resolve }) => (
    <LabsProbeCard
      labs={probes.labs}
      labsBusy={probes.labsBusy}
      onLabs={probes.runLabs}
      unauth={probes.unauth}
      unauthBusy={probes.unauthBusy}
      onUnauth={probes.runUnauth}
      resolveBox={
        <>
          <LastLabsRun labs={probes.labs} last={resolve(LABS_CHECK)} />
          <ResolveBox about="Labs probe" guides={labsGuides(resolve)} />
        </>
      }
    />
  ),
};

function EveryCard(page) {
  const { ops, derived } = page;
  return (
    <>
      <FromSnapshot ops={ops}>
        <div className={GRID}>
          {readinessCard(page)}
          {publishingCard(page)}
        </div>
        <div className={GRID}>
          {(derived.agents || [derived.agent]).map((agent, index) => (
            <ContentAgentCard key={agent?.id || `agent-${index}`} agent={agent} />
          ))}
          {signalsCard(page)}
        </div>
      </FromSnapshot>
    </>
  );
}

export function OverviewTab({ filter, onFilter, ...page }) {
  const { ops, derived, identity, probes, resolve, storedPending, storedError } = page;
  const labsStatus = resolve(LABS_CHECK).status;
  const states = glanceStates({
    ops,
    identity,
    snapshot: derived.snapshot,
    labs: {
      status: labsStatus,
      pending: probes.labsBusy || (storedPending && labsStatus === 'unknown'),
      unread: Boolean(storedError),
    },
  });
  return (
    <div className="space-y-4">
      <GlanceStrip states={states} filter={filter} onFilter={onFilter} />
      {filter ? FILTERED[filter.id](page) : <EveryCard {...page} />}
      {/* Its own read, and super_admin only: the yearly content archive and its dry run (ADR 0046).
          Hidden and not removed by a filter, so a dry run being started is not forgotten and Reset
          does not read it again. The check of the older article store below it is super_admin only
          too, and reads nothing until its button is pressed (ADR 0064). */}
      <div hidden={Boolean(filter)} className="space-y-4">
        <ArchiveCard />
        <OldArticlesCard />
      </div>
    </div>
  );
}

export function AlertsTab({ ops, derived, alerts }) {
  return (
    <div className="space-y-4">
      <TabHeading title="Alerts">
        Problems the site’s own checks raised. You can acknowledge one, resolve it or open it again.
        Below them is every alert sent to your phone, which you can send again.
      </TabHeading>
      <AlertsPanel ops={ops} derived={derived} alerts={alerts} />
      {/* Its own read, so a snapshot that could not load still shows what reached the phone. */}
      <SentAlertsCard />
    </div>
  );
}

export function ChecksTab({
  smoke,
  identity,
  identityRunning,
  rerunIdentity,
  probes,
  runner,
  resolve,
  now,
}) {
  return (
    <div className="space-y-4">
      <TabHeading
        title="Checks"
        action={
          <ProbeButton busy={identityRunning} icon={RefreshCw} onClick={rerunIdentity}>
            Re-run identity checks
          </ProbeButton>
        }
      >
        These run when you press their button, with your own sign-in, and they do real work.
      </TabHeading>

      <ProbeGrid
        probes={PROBES}
        resolve={resolve}
        running={runner.running}
        runningAll={runner.runningAll}
        onRun={runner.runOne}
        onRunAll={runner.runAll}
        now={now}
      />

      <div className="space-y-4">
        <h2 className="type-section-title">The detail behind the session checks</h2>
        <SmokeActionsCard
          runningAction={smoke.runningAction}
          actionInfoOpen={smoke.actionInfoOpen}
          actionMessage={smoke.actionMessage}
          actionError={smoke.actionError}
          onRunAction={smoke.runAction}
          onToggleActionInfo={smoke.toggleActionInfo}
        />

        <TokenClaimsCard identity={identity} />
        <AdminRegistryCard identity={identity} />
        <LabsProbeCard
          labs={probes.labs}
          labsBusy={probes.labsBusy}
          onLabs={probes.runLabs}
          unauth={probes.unauth}
          unauthBusy={probes.unauthBusy}
          onUnauth={probes.runUnauth}
        />
      </div>
    </div>
  );
}

export function ReportTab({ report, settling, copyReport }) {
  return (
    <Card>
      <CardHeading
        title="Report"
        actions={
          <div className="flex flex-col items-end gap-1">
            <Button
              size="sm"
              onClick={copyReport}
              disabled={settling}
              title={settling ? 'Checks still running' : 'Copy the Markdown report'}
            >
              <ClipboardCopy className="mr-2 h-4 w-4" aria-hidden="true" /> Copy report
            </Button>
            {settling ? (
              <p className="flex items-center gap-1 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checks are still
                running, so this report is not final yet
              </p>
            ) : null}
          </div>
        }
      >
        This is the text that Copy report copies: every check’s last status, and the Code and
        security and Security findings summaries if you opened those tabs. Keep it private, and
        don’t paste it in a public issue or pull request. Print this page for a paper copy.
      </CardHeading>
      <CardContent className="pt-0">
        <pre
          className="max-h-105 overflow-auto whitespace-pre-wrap wrap-break-word rounded-xl border border-border bg-muted/60 p-4 md:p-6 font-mono text-xs print:max-h-none"
          aria-label="Diagnostics report"
        >
          {report}
        </pre>
      </CardContent>
    </Card>
  );
}
