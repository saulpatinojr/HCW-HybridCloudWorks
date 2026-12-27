/**
 * Dashboard (ADR 0033 §4): where every pursuit stands at a glance — the
 * programs in play, readiness per pursued program with what is missing,
 * what is dated and coming (deadlines, renewals, windows), evidence about to
 * stop counting, what was added lately, the next actions in words, and the
 * status overview. Everything here points at the tab that acts on it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowRight } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import {
  APPLICATION_STATUSES,
  isHeld,
  currentState,
  PURSUING_STATUSES,
  ambassadorStatusInfo,
  expiringEvidence,
  programById,
  programsInPlay,
  recentEvidence,
  recommendedActions,
  sourceLabel,
  readinessPeriodFor,
  statusCounts,
  todayIso,
  upcomingDeadlines,
} from './ambassadorModel';
import { applicationsThatCount } from './membershipModel';
import RecordLink from '@/components/admin/shared/RecordLink';
import { applicationHref, evidenceRowHref, programHref } from '@/lib/itemLinks';
import { ReadinessPanel, ReadsStatus, allLanded, whenText } from './Parts';
import QuietSelect from './QuietSelect';
import { READINESS_SORTS, providerChoices, readinessCards, sortCards } from './listViews';
import useReadiness from './useReadiness';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { organisationAccent } from '@/lib/organisationLogos';
import { cn } from '@/lib/utils';

function Stat({ label, value, hint }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="mb-0 text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mb-0 text-2xl font-bold tabular-nums">{value}</p>
        {hint && <p className="mb-0 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

/** One pursued program's readiness; reports the result up for the recommended actions. */
function ProgramReadiness({ program, application, hidden, onLoaded, onOpen }) {
  const readiness = useReadiness(program.id, readinessPeriodFor(program, application));
  useEffect(() => {
    if (readiness.loaded) onLoaded(program.id, readiness.data);
  }, [program.id, readiness.loaded, readiness.data, onLoaded]);
  const accent = organisationAccent(program.provider, 'org-card');
  return (
    <Card
      hidden={hidden}
      className={cn('min-w-0', accent.className, hidden && 'hidden')}
      style={accent.style}
    >
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 pb-2">
        <div className="min-w-0">
          <CardTitle className="break-words text-base leading-snug">
            <RecordLink
              href={applicationHref(application.id)}
              onOpen={() => onOpen(application.id)}
            >
              {program.name}
            </RecordLink>
          </CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-2">
            <OrganisationLogo name={program.provider} size="sm" />
            {program.provider}
            <StatusBadge size="xs" status={ambassadorStatusInfo(application.status)} />
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={() => onOpen(application.id)}>
          Open application <ArrowRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </CardHeader>
      <CardContent>
        {readiness.loading && <TabLoading>Computing readiness…</TabLoading>}
        {readiness.error && <p className="mb-0 text-sm text-destructive">{readiness.error}</p>}
        {readiness.loaded && <ReadinessPanel readiness={readiness.data} compact />}
        {readiness.loaded && readiness.data.missing.length > 0 && (
          <p className="mb-0 mt-2 text-xs text-muted-foreground">
            Missing:{' '}
            {readiness.data.missing
              .map((m) => `${m.shortfall} more ${m.label.toLowerCase()}`)
              .join(', ')}
            .
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Readiness by program: a card per pursued application. With more than one
 * card, two small pull-downs beside the heading filter and sort them.
 */
function ReadinessSection({ pursued, byId, readinessById, onLoaded, nav }) {
  const [provider, setProvider] = useState('');
  const [sort, setSort] = useState('');
  const cards = readinessCards(pursued, byId);
  const providers = providerChoices(cards);
  // The provider chosen may have no card left; every card is then shown.
  const chosen = providers.some(({ value }) => value === provider) ? provider : '';
  return (
    <section className="space-y-3" aria-labelledby="ambassador-readiness-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2
          id="ambassador-readiness-heading"
          className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {/* Was "Readiness per pursued program" (#1951: three words at most). */}
          Readiness by program
        </h2>
        {cards.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <QuietSelect
              label="Show readiness for"
              value={chosen}
              onChange={setProvider}
              options={providers}
            />
            <QuietSelect
              label="Sort readiness by"
              value={sort}
              onChange={setSort}
              options={READINESS_SORTS}
            />
          </div>
        )}
      </div>
      {pursued.length === 0 ? (
        <EmptyState
          compact
          title="Nothing is being pursued yet."
          description="Pick a program on the Programs tab and start an application; readiness appears here."
          action={
            <Button size="sm" onClick={() => nav.setTab('programs')}>
              Browse programs
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* A card filtered out is hidden, not removed, so its readiness is not read again. */}
          {sortCards(cards, sort, readinessById).map(({ application, program }) => (
            <ProgramReadiness
              key={application.id}
              program={program}
              application={application}
              hidden={Boolean(chosen) && program.provider !== chosen}
              onLoaded={onLoaded}
              onOpen={nav.openApplication}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function DatedList({ title, items, empty, render }) {
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2">
        <CardTitle className="truncate text-base leading-normal" title={title}>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="mb-0 text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="space-y-1.5 text-sm">{items.map(render)}</ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function DashboardTab({ hub, nav }) {
  const { programs, applications, evidence } = hub;
  const reads = [programs, applications, evidence];
  const [readinessById, setReadinessById] = useState({});
  const onLoaded = React.useCallback((programId, data) => {
    setReadinessById((current) =>
      current[programId] === data ? current : { ...current, [programId]: data }
    );
  }, []);
  const today = todayIso();

  // An application for a program with no application to decide is not one being pursued.
  const counted = useMemo(
    () => applicationsThatCount(applications.data, programs.data),
    [applications.data, programs.data]
  );
  const pursued = useMemo(
    () => counted.filter((a) => PURSUING_STATUSES.includes(currentState(a.status))),
    [counted]
  );
  const held = useMemo(
    // A membership is held by the program's state, not by where its application stands:
    // it stays held while a renewal is prepared, and stops when it has expired.
    () => programs.data.filter((p) => p.enabled !== false && isHeld(p)),
    [programs.data]
  );
  const byId = useMemo(() => programById(programs.data), [programs.data]);
  const deadlines = useMemo(
    () => upcomingDeadlines(counted, programs.data, { today }),
    [counted, programs.data, today]
  );
  const expiring = useMemo(
    () => expiringEvidence(evidence.data, { today }),
    [evidence.data, today]
  );
  const recent = useMemo(() => recentEvidence(evidence.data), [evidence.data]);
  const actions = useMemo(
    () =>
      recommendedActions({
        applications: counted,
        programs: programs.data,
        evidence: evidence.data,
        readinessById,
        today,
      }),
    [counted, programs.data, evidence.data, readinessById, today]
  );
  const counts = useMemo(() => statusCounts(counted), [counted]);

  return (
    <div className="space-y-4">
      <ReadsStatus reads={reads} label="the Ambassador page" />
      {allLanded(reads) && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4" role="group" aria-label="Overview">
            <Stat
              label="Programs"
              value={programsInPlay(programs.data).filter((p) => p.enabled !== false).length}
              hint={`${programs.data.length} in the catalogue`}
            />
            <Stat label="Pursued" value={pursued.length} hint="applications in progress" />
            <Stat label="Held" value={held.length} hint="memberships active or due for renewal" />
            <Stat
              label="Evidence"
              value={evidence.data.length}
              hint={`${expiring.length} aging out soon`}
            />
          </div>

          <ReadinessSection
            pursued={pursued}
            byId={byId}
            readinessById={readinessById}
            onLoaded={onLoaded}
            nav={nav}
          />

          <div className="grid gap-4 md:grid-cols-2">
            <DatedList
              title="Coming up"
              items={deadlines}
              empty="No deadlines, renewals or windows in the next 120 days."
              render={(item) => (
                <li
                  key={`${item.kind}-${item.href}-${item.date}`}
                  className="flex justify-between gap-2"
                >
                  {/* A window is the program's; a deadline or a renewal is its application's. */}
                  {item.kind === 'window' ? (
                    <RecordLink
                      className="min-w-0 break-words"
                      href={programHref(item.href)}
                      onOpen={() => nav.openProgram(item.href)}
                    >
                      {item.label}
                    </RecordLink>
                  ) : (
                    <RecordLink
                      className="min-w-0 break-words"
                      href={applicationHref(item.href)}
                      onOpen={() => nav.openApplication(item.href)}
                    >
                      {item.label}
                    </RecordLink>
                  )}
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {whenText(item.date, today)}
                  </span>
                </li>
              )}
            />
            <DatedList
              title="Recommended next actions"
              items={actions}
              empty="Nothing outstanding from what the hub can see."
              render={(action) => (
                <li key={action} className="break-words">
                  {action}
                </li>
              )}
            />
            {/* Was "Evidence about to stop counting" (#1951: three words at most). */}
            <DatedList
              title="Evidence aging out"
              items={expiring}
              empty="No evidence is ten to twelve months old."
              render={(item) => (
                <li key={item.id} className="flex justify-between gap-2">
                  <RecordLink
                    className="min-w-0 break-words"
                    href={evidenceRowHref(item.id)}
                    onOpen={() => nav.openEvidence(item.id)}
                  >
                    {item.title}
                  </RecordLink>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {item.date}
                  </span>
                </li>
              )}
            />
            <DatedList
              title="Recent evidence"
              items={recent}
              empty="No evidence yet. Import talks, certifications and articles on the Evidence tab."
              render={(item) => (
                <li key={item.id} className="flex justify-between gap-2">
                  <span className="min-w-0 break-words">
                    <RecordLink
                      href={evidenceRowHref(item.id)}
                      onOpen={() => nav.openEvidence(item.id)}
                    >
                      {item.title}
                    </RecordLink>{' '}
                    <span className="text-xs text-muted-foreground">
                      · {sourceLabel(item.sourceModule)}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {item.date || '—'}
                  </span>
                </li>
              )}
            />
          </div>

          <section aria-labelledby="ambassador-status-heading" className="space-y-2">
            <h2
              id="ambassador-status-heading"
              className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Status overview
            </h2>
            <div className="flex flex-wrap gap-2">
              {APPLICATION_STATUSES.filter((s) => counts[s] > 0).map((status) => (
                <span key={status} className="flex items-center gap-1 text-sm">
                  <StatusBadge size="xs" status={ambassadorStatusInfo(status)} />
                  <span className="tabular-nums">{counts[status]}</span>
                </span>
              ))}
              {applications.data.length === 0 && (
                <p className="mb-0 text-sm text-muted-foreground">No applications yet.</p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
