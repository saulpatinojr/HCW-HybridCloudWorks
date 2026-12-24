import React from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import InfoCard from '@/components/admin/shared/InfoCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import { PULSE_INTERVAL_MS, describeAge, describeWindow, pulseStatus } from '@/lib/status';
import { ClipboardCopy, HeartPulse, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import {
  OperationalSignalsCard,
  PipelineReadinessCard,
  PublishingOpsCard,
  WorkflowAlertsCard,
  readinessStatus,
  ContentAgentCard,
} from './signals';
import {
  AdminRegistryCard,
  LabsProbeCard,
  ProbeButton,
  SmokeActionsCard,
  TokenClaimsCard,
  evaluateIdentity,
  evaluateLabsProbe,
  verdictStatus,
} from './probes';
import ProbeGrid from './ProbeCards';
import { PROBES } from './probeRegistry';
import SentAlertsCard from './SentAlertsCard';
import ArchiveCard from './ArchiveCard';
import ResolveBox from './ResolveBox';
import { identityGuides, labsGuides, registryGuides } from './resolveGuides';
import { OVERVIEW_FILTERS } from './overviewFilter';

/**
 * One item of the strip: its label and its state, and a button that shows only its cards. Pressing
 * the chosen one again shows everything, the same as Reset.
 */
export function GlanceItem({ id, label, active, onSelect, children }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(active ? null : id)}
      className={`flex items-center gap-2 rounded-lg border px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active ? 'border-primary bg-primary/10' : 'border-border bg-background hover:border-primary'
      }`}
    >
      <span className={active ? 'font-medium text-foreground' : 'text-muted-foreground'}>
        {label}
      </span>
      {children}
    </button>
  );
}

function CountBadge({ loaded, count }) {
  if (!loaded) return <StatusBadge system="unknown" />;
  return <Badge variant={count > 0 ? 'destructive' : 'secondary'}>{count || 0}</Badge>;
}

/**
 * The observed half and the verified half on one line, each item a filter for the cards below.
 */
export function AtAGlance({
  snapshotLoaded,
  readiness,
  openAlertCount,
  signals,
  identityVerdict,
  labsVerdict,
  filter,
  onFilter,
}) {
  const states = {
    runtime: <StatusBadge system={snapshotLoaded ? readinessStatus(readiness) : 'unknown'} />,
    alerts: <CountBadge loaded={snapshotLoaded} count={openAlertCount} />,
    failures: <CountBadge loaded={snapshotLoaded} count={signals.publishFailureCount} />,
    identity: <StatusBadge system={verdictStatus(identityVerdict.pass)} />,
    labs: <StatusBadge system={verdictStatus(labsVerdict.pass)} />,
  };
  return (
    <div
      role="group"
      aria-label="Health at a glance"
      className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-sm"
    >
      {OVERVIEW_FILTERS.map(({ id, label }) => (
        <GlanceItem key={id} id={id} label={label} active={filter?.id === id} onSelect={onFilter}>
          {states[id]}
        </GlanceItem>
      ))}
      {/* What the tab below is a reading of, one press away (#1951). */}
      <span className="ml-auto flex items-center gap-1">
        {/* aria-disabled, not disabled: pressing it must not drop the keyboard's place. */}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-disabled={!filter}
          className={filter ? '' : 'cursor-default opacity-50'}
          onClick={() => filter && onFilter(null)}
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </Button>
        <InfoCard label="About this snapshot" align="end">
          One read of the ops-health snapshot, written by timers that ran without anyone watching.
          Press an item to see only its cards; Reset shows them all. Each card says when it was read
          and how to resolve what it shows.
        </InfoCard>
      </span>
      <span className="sr-only" role="status">
        {filter ? `Showing ${filter.label} only.` : 'Showing everything.'}
      </span>
    </div>
  );
}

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
        <span className="min-w-0 text-xs text-muted-foreground">
          {line}
          {error ? ` The stored results could not be re-read: ${error}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-2" data-testid="hub-status">
        <span className="text-muted-foreground">Hub</span>
        <StatusBadge system={hub} size="xs" />
      </span>
      {causes.length ? (
        <div
          className="flex w-full flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-xs"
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
  if (ops.loading) return <TabLoading>Reading the ops-health snapshot…</TabLoading>;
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
  labs: ({ probes, judge }) => (
    <LabsProbeCard
      labs={probes.labs}
      labsBusy={probes.labsBusy}
      onLabs={probes.runLabs}
      unauth={probes.unauth}
      unauthBusy={probes.unauthBusy}
      onUnauth={probes.runUnauth}
      resolveBox={<ResolveBox about="Labs probe" guides={labsGuides(judge)} />}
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
  const { ops, derived, identity, labs } = page;
  return (
    <div className="space-y-4">
      <AtAGlance
        snapshotLoaded={ops.loaded}
        readiness={derived.readiness}
        openAlertCount={derived.openAlertCount}
        signals={derived.operationalSignals}
        identityVerdict={evaluateIdentity(identity?.token, identity?.admin)}
        labsVerdict={evaluateLabsProbe(labs)}
        filter={filter}
        onFilter={onFilter}
      />
      {filter ? FILTERED[filter.id](page) : <EveryCard {...page} />}
      {/* Its own read, and super_admin only: the yearly content archive and its dry run (ADR 0046).
          Hidden and not removed by a filter, so a dry run being started is not forgotten and Reset
          does not read it again. */}
      <div hidden={Boolean(filter)}>
        <ArchiveCard />
      </div>
    </div>
  );
}

export function AlertsTab({ ops, derived, alerts }) {
  return (
    <div className="space-y-4">
      <TabHeading title="Alerts">
        Alerts the workflows raised. Acknowledging, resolving or reopening one writes to the alert
        and re-reads the snapshot. Below them, every alert sent to your phone, which you can send
        again.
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
        Checks that run in this signed-in session and do real work. Nothing here is true until you
        press the button that makes it true.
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
        <h2 className="text-lg font-semibold">The detail behind the session checks</h2>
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
              <ClipboardCopy className="mr-2 h-3.5 w-3.5" aria-hidden="true" /> Copy report
            </Button>
            {settling ? (
              <p className="flex items-center gap-1 text-xs text-muted-foreground" role="status">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Checks still running
                — the report is not final
              </p>
            ) : null}
          </div>
        }
      >
        What Copy report puts on the clipboard: the checks on the Checks tab as they stand, every
        probe&apos;s last status, and the Code and Security and Security findings summaries if those
        tabs were read: claim names, booleans, statuses, job ids, Qlty and Aikido counts, and the
        names of Aikido&apos;s top rules. Keep it private: it is not for a public issue or pull
        request. Print this page for a paper copy.
      </CardHeading>
      <CardContent className="pt-0">
        <pre
          className="max-h-105 overflow-auto whitespace-pre-wrap wrap-break-word rounded-xl border border-border bg-muted/60 p-4 font-mono text-xs print:max-h-none"
          aria-label="Diagnostics report"
        >
          {report}
        </pre>
      </CardContent>
    </Card>
  );
}
