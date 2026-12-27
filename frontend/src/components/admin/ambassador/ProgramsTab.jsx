/**
 * Programs (ADR 0033 §4): the programs on offer as cards (provider, the
 * program's state, the window, one line of what the program is), filtered
 * and sorted by the bar above them, with Details (eligibility, criteria,
 * requirements, recommended activities, the application link, and this
 * program's readiness) and Start application. Editing the catalogue is the
 * Settings tab's job; this tab reads it. A disabled program is not listed
 * here: it is kept on Settings (programList.js).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FileUp, Plus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import {
  AMBASSADOR_STATUS,
  MEMBERSHIP_STATUS,
  ambassadorStatusInfo,
  childProgramsOf,
  isHeld,
  isProfile,
  latestApplicationFor,
  membershipOf,
  programById,
  todayIso,
  upkeepProgress,
  windowState,
} from './ambassadorModel';
import {
  NO_APPLICATION,
  NO_FILTERS,
  PROGRAM_SORTS,
  filterChoices,
  filterRows,
  programRows,
  sortRows,
} from './programList';
import LabelledSearch from '@/components/admin/shared/LabelledSearch';
import { Field, INPUT, ReadsStatus, allLanded } from './Parts';
import {
  AdditionalPrograms,
  ApplicationButton,
  ProgramDetails,
  UpkeepLine,
  WINDOW_BADGE,
} from './ProgramParts';
import ProgramChecklist from './ProgramChecklist';
import TierProgress from './TierProgress';
import EvidenceEditor from './EvidenceEditor';
import PointsImportDialog, { pointsSummary } from './PointsImportDialog';
import { MEMBER_BADGE, entryPrefill, isMemberFromStart, takesPointsSheet } from './membershipModel';
import { DraftForProgramButton } from './ProgramPipeline';
import { LINK_PARAMS, applicationHref, programHref } from '@/lib/itemLinks';
import RecordLink from '@/components/admin/shared/RecordLink';
import { useToast } from '@/components/ui/use-toast';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { organisationAccent } from '@/lib/organisationLogos';
import { cn } from '@/lib/utils';

function membershipBadge(program) {
  if (isMemberFromStart(program)) return MEMBER_BADGE;
  return MEMBERSHIP_STATUS[membershipOf(program)];
}

// Upkeep is shown for a held membership with upkeep rules, once the
// evidence read has landed.
function showsUpkeep(program, evidenceRows) {
  return isHeld(program) && Boolean(evidenceRows) && Boolean(program.upkeep);
}

const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

/** What each program state says about its dates. */
const MEMBERSHIP_WORDS = {
  none: () => '',
  denied: (m) =>
    m.opens
      ? `A new application can start on ${m.opens}.`
      : 'Add the end date in its profile: the day a new application can start.',
  expired: (m) => `Ended ${m.due}; no new application was submitted.`,
  renewal_due: (m) =>
    m.daysLeft < 0
      ? `Ended ${m.due}; the new application is submitted.`
      : `Renewal due ${m.due}, in ${days(m.daysLeft)}.`,
  active: (m) => `Held since ${m.startDate}, until ${m.due}.`,
};

/** The dates behind a program's state, in one line; '' when it is not a member and nothing is recorded. */
export function membershipLine(program) {
  if (isMemberFromStart(program)) {
    const { since } = program.joining;
    return since ? `Member since ${since}.` : 'Member from day one; there is no application.';
  }
  const m = program.membership;
  if (!m) return '';
  const held = m.state !== 'none' && m.state !== 'denied';
  if (held && m.needsDates) return 'Add the start and end dates in its profile.';
  return (MEMBERSHIP_WORDS[m.state] || MEMBERSHIP_WORDS.none)(m);
}

/** " · application preparing, 38%", or " · profile repository" once it is Accepted or Denied. */
function applicationWords(application) {
  if (!application) return '';
  const label = ambassadorStatusInfo(application.status).label.toLowerCase();
  if (isProfile(application)) return ` · ${label} · profile repository`;
  const percent = application.lifecycle?.completion?.percent;
  return ` · application ${label}${percent === undefined || percent === null ? '' : `, ${percent}%`}`;
}

/** What a card's name opens, said on hover and to a screen reader. */
function cardLinkTitle(application) {
  if (!application) return 'Open the program’s details';
  return isProfile(application) ? 'Open the profile' : 'Open the application';
}

/** A card's buttons: an entry for a program with members from day one, an application for the others. */
function CardActions({
  program,
  application,
  starting,
  onDetails,
  onStart,
  onAddEntry,
  onImportPoints,
}) {
  const member = isMemberFromStart(program);
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => onDetails(program.id)}>
        Details
      </Button>
      {member && onAddEntry && (
        <Button size="sm" onClick={() => onAddEntry(program)}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add entry
        </Button>
      )}
      {onImportPoints && (
        <Button size="sm" variant="outline" onClick={() => onImportPoints(program)}>
          <FileUp className="mr-1 h-3.5 w-3.5" /> Import points
        </Button>
      )}
      {/* An application started before the program was marked as one with
              members from day one can still be opened. */}
      {(!member || application) && (
        <ApplicationButton
          size="sm"
          variant={member ? 'outline' : undefined}
          program={program}
          application={application}
          starting={starting === program.id}
          onStart={onStart}
        />
      )}
      {/* A held membership starts its next piece from here, whether or not
              its program states an activity rule, and without waiting for the
              evidence list (#1886, review of #1891). */}
      {isHeld(program) && <DraftForProgramButton program={program} />}
    </div>
  );
}

/** One program in the catalogue, with Details and its application. */
export function ProgramCard({
  program,
  programs,
  byId,
  today,
  evidenceRows,
  application,
  starting,
  onDetails,
  onStart,
  onOpen,
  onAddEntry,
  onImportPoints,
}) {
  const member = isMemberFromStart(program);
  // The record a member program's card opens is the program: there is no application to open.
  const record = member ? null : application;
  const requirementCount = (program.requirements || []).length;
  const accent = organisationAccent(program.provider, 'org-card');
  return (
    <Card
      className={cn('min-w-0', accent.className)}
      style={accent.style}
      data-testid="program-card"
    >
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-start justify-between gap-3 text-base">
          {/* The name opens the program's application (its profile, once it is
              Accepted or Denied); with no application yet, the program's details. */}
          <span className="min-w-0 flex-1 basis-40 break-words leading-snug">
            <RecordLink
              href={record ? applicationHref(record.id) : programHref(program.id)}
              title={cardLinkTitle(record)}
              onOpen={onOpen ? () => onOpen(program, record) : undefined}
            >
              {program.name}
            </RecordLink>
          </span>
          <span className="flex flex-wrap gap-2">
            <StatusBadge size="xs" status={membershipBadge(program)} />
            {!member && (
              <StatusBadge size="xs" status={WINDOW_BADGE[windowState(program, today)]} />
            )}
          </span>
        </CardTitle>
        <CardDescription>
          <OrganisationLogo name={program.provider} size="sm" className="mr-2 align-middle" />
          {program.provider} · {program.category}
          {program.parentProgramId &&
            ` · additional to ${byId.get(program.parentProgramId)?.name || 'another program'}`}
          {applicationWords(record)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="line-clamp-3 text-sm">{program.description}</p>
        <p className="text-xs text-muted-foreground">
          {requirementCount === 1 ? 'Requirement' : 'Requirements'} to meet: {requirementCount}
          {program.applicationWindow?.note ? ` · ${program.applicationWindow.note}` : ''}
        </p>
        {membershipLine(program) && (
          <p className="text-xs text-muted-foreground" data-testid="program-membership-line">
            {membershipLine(program)}
          </p>
        )}
        {showsUpkeep(program, evidenceRows) && (
          <UpkeepLine
            progress={upkeepProgress(program, evidenceRows, today)}
            trackerUrl={program.contributionTrackerUrl}
          />
        )}
        <TierProgress program={program} evidence={evidenceRows} today={today} />
        <ProgramChecklist program={program} />
        <AdditionalPrograms
          program={program}
          additional={childProgramsOf(programs, program.id)}
          byId={byId}
          asLine
        />
        <CardActions
          program={program}
          application={application}
          starting={starting}
          onDetails={onDetails}
          onStart={onStart}
          onAddEntry={onAddEntry}
          onImportPoints={onImportPoints}
        />
      </CardContent>
    </Card>
  );
}

/**
 * The open program, kept in step with `?program=<id>` both ways (#1886,
 * review of #1891): a link, Back or Forward opens or closes it, and opening
 * or closing it here writes the address, as the Applications tab does with
 * `?application=`. A Pipeline chip that says "Ambassador · <program>" leads
 * here (lib/pageLinks.js).
 */
function useProgramSelection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedProgram = searchParams.get(LINK_PARAMS.program);
  const [selected, setSelected] = useState(linkedProgram);
  // When the address changes under the page, follow it (React's "adjust
  // state while rendering" pattern, not an effect).
  const [seenProgram, setSeenProgram] = useState(linkedProgram);
  if (linkedProgram !== seenProgram) {
    setSeenProgram(linkedProgram);
    setSelected(linkedProgram);
  }
  const select = useCallback(
    (id) => {
      setSelected(id);
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', 'programs');
        if (id) next.set(LINK_PARAMS.program, id);
        else next.delete(LINK_PARAMS.program);
        return next;
      });
    },
    [setSearchParams]
  );
  return [selected, select];
}

const FILTER_SELECT = `${INPUT} h-9`;

/** One pull-down of the filter bar. */
function FilterSelect({ id, label, value, onChange, children }) {
  return (
    <Field id={id} label={label} className="min-w-40">
      <select
        id={id}
        aria-label={label}
        className={FILTER_SELECT}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </Field>
  );
}

/**
 * The bar above the cards: search, three filters and the sort. A filter
 * offers only the values some listed program has.
 */
export function ProgramListBar({ filters, sort, choices, shown, total, onFilters, onSort }) {
  const set = (key) => (value) => onFilters({ ...filters, [key]: value });
  const filtered = Object.values(filters).some(Boolean);
  return (
    <div className="space-y-2" data-testid="program-list-bar">
      <div className="flex flex-wrap items-end gap-3">
        <LabelledSearch
          id="program-search"
          label="Search programs"
          value={filters.text}
          onChange={set('text')}
          placeholder="Name, provider or category"
        />
        <FilterSelect
          id="program-filter-state"
          label="Program state"
          value={filters.membership}
          onChange={set('membership')}
        >
          <option value="">All</option>
          {choices.memberships.map((state) => (
            <option key={state} value={state}>
              {MEMBERSHIP_STATUS[state].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="program-filter-application"
          label="Application state"
          value={filters.application}
          onChange={set('application')}
        >
          <option value="">All</option>
          {choices.applications.map((state) => (
            <option key={state} value={state}>
              {state === NO_APPLICATION ? 'No application' : AMBASSADOR_STATUS[state].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="program-filter-provider"
          label="Provider"
          value={filters.provider}
          onChange={set('provider')}
        >
          <option value="">All</option>
          {choices.providers.map((provider) => (
            <option key={provider} value={provider}>
              {provider}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="program-sort" label="Sort by" value={sort} onChange={onSort}>
          {PROGRAM_SORTS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </FilterSelect>
      </div>
      <p className="mb-0 text-xs text-muted-foreground" role="status">
        Showing {shown} of {total} programs.
        {filtered && (
          <Button
            size="sm"
            variant="link"
            className="h-auto px-1 py-0 text-xs"
            onClick={() => onFilters(NO_FILTERS)}
          >
            Clear filters
          </Button>
        )}
      </p>
    </div>
  );
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The message after filing one piece. The import answers 200 whether it
 * filed the piece or not (review of #1890), so the message follows what it
 * actually did with this id: filed, not filed (no longer live), or filed
 * before.
 */
export function filingMessage(result, contentId, programName) {
  if (listOf(result.created).some((row) => row?.sourceId === contentId)) {
    return { title: `Filed as evidence for ${programName}` };
  }
  if (listOf(result.missing).includes(contentId)) {
    return {
      title: 'Not filed',
      description: 'That piece is no longer live, so it cannot be filed as evidence.',
      variant: 'destructive',
    };
  }
  return {
    title: 'Already filed',
    description: 'It was filed before; attach it to this program on the Evidence tab.',
  };
}

/** The Programs tab: the catalogue as cards, each with its details and Start application. */
export default function ProgramsTab({ hub, nav }) {
  const { programs, applications, evidence } = hub;
  // Upkeep counts wait for the evidence read: a count taken before it lands
  // would read as nothing filed.
  const evidenceRows = evidence && allLanded([evidence]) ? evidence.data : null;
  const reads = [programs, applications];
  const [detailsId, setDetailsId] = useProgramSelection();
  const [starting, setStarting] = useState(null);
  const [filing, setFiling] = useState(null);
  const [addingTo, setAddingTo] = useState(null); // the program a new entry is for
  const [pointsFor, setPointsFor] = useState(null); // the program a points sheet is for
  const { toast } = useToast();
  const today = todayIso();

  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState('catalogue');

  // The programs on offer: enabled ones, a program additional to another
  // after its parent and only once that membership is held (programList.js).
  const rows = useMemo(
    () => programRows(programs.data, applications.data, today),
    [programs.data, applications.data, today]
  );
  const choices = useMemo(() => filterChoices(rows), [rows]);
  const ordered = useMemo(() => sortRows(filterRows(rows, filters), sort), [rows, filters, sort]);
  const byId = useMemo(() => programById(programs.data), [programs.data]);

  // One application per program: the one there is is opened, never a second made.
  const start = async (programId) => {
    const held = latestApplicationFor(applications.data, programId);
    if (held) {
      setDetailsId(null);
      nav.openApplication(held.id);
      return;
    }
    setStarting(programId);
    const created = await hub.writes.createApplication({ programId });
    setStarting(null);
    if (created) {
      setDetailsId(null);
      nav.openApplication(created.id);
    }
  };

  // A card's name: the application the program has, or its details when it has none.
  const openRecord = (program, application) => {
    if (application) nav.openApplication(application.id);
    else setDetailsId(program.id);
  };

  // From the whole list, not just the cards shown: a link may name a program
  // whose card is hidden (a disabled program, or an additional program whose
  // parent membership is not held).
  const details = programs.data.find((p) => p.id === detailsId && !p.softDeletedAt) || null;
  const linkedMissing = Boolean(detailsId) && allLanded(reads) && !details;

  // A live piece from the Pipeline becomes evidence for this program through
  // the existing import from Published content (one row per piece, so a
  // second click finds the first row).
  const fileEvidence = async (contentId) => {
    if (!details || filing) return;
    setFiling(contentId);
    const result = await hub.writes.importEvidence('content', [contentId], [details.id]);
    setFiling(null);
    // Null means refused: the write guard's toast already said why.
    if (result) toast(filingMessage(result, contentId, details.name));
  };

  const importPoints = async (text) => {
    const result = await hub.writes.importEvidenceCsv('program-points', text, [pointsFor.id]);
    if (result) toast({ title: 'Points imported', description: pointsSummary(result) });
    return Boolean(result);
  };

  return (
    <div className="space-y-4">
      {/* The tab opens on its heading, with what the list is behind the
          question mark (#1951). The caution about requirements stays on
          the page, where the cards are read. */}
      <div className="space-y-1">
        <SectionHeading as="h2" className="text-base" title="Programs">
          The programs worth pursuing, seeded from the published program rules and edited on
          Settings; a seed added later joins the catalogue on the next read.
        </SectionHeading>
        <p className="text-sm text-muted-foreground last:mb-0" data-testid="requirements-caution">
          Every requirement is a starting point until you match it to the program&apos;s current
          published rules.
        </p>
      </div>
      <ReadsStatus reads={reads} label="programs" />
      {linkedMissing && (
        <p className="mb-0 text-sm text-muted-foreground" role="status">
          The program that link names is no longer in the catalogue.
        </p>
      )}
      {allLanded(reads) && rows.length === 0 && (
        <EmptyState
          title="No programs on offer."
          description="Add one, or re-enable a disabled one, on the Settings tab."
          action={
            <Button size="sm" onClick={() => nav.setTab('settings')}>
              Open Settings
            </Button>
          }
        />
      )}
      {allLanded(reads) && rows.length > 0 && (
        <>
          <ProgramListBar
            filters={filters}
            sort={sort}
            choices={choices}
            shown={ordered.length}
            total={rows.length}
            onFilters={setFilters}
            onSort={setSort}
          />
          {ordered.length === 0 && (
            <p className="mb-0 text-sm text-muted-foreground" role="status">
              No program matches these filters.
            </p>
          )}
          <div className="grid min-w-0 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {ordered.map(({ program, application }) => (
              <ProgramCard
                key={program.id}
                program={program}
                programs={programs.data}
                byId={byId}
                today={today}
                evidenceRows={evidenceRows}
                application={application}
                starting={starting}
                onDetails={setDetailsId}
                onStart={start}
                onOpen={openRecord}
                onAddEntry={setAddingTo}
                onImportPoints={takesPointsSheet(program, programs.data) ? setPointsFor : undefined}
              />
            ))}
          </div>
        </>
      )}
      {addingTo && (
        <EvidenceEditor
          item={null}
          prefill={entryPrefill(addingTo)}
          programs={programs.data}
          onClose={() => setAddingTo(null)}
          onSave={async (payload) => Boolean(await hub.writes.createEvidence(payload))}
          saving={Boolean(hub.busyIds?.has('evidence:new'))}
        />
      )}
      {pointsFor && (
        <PointsImportDialog
          program={pointsFor}
          onClose={() => setPointsFor(null)}
          onImport={importPoints}
          importing={Boolean(hub.busyIds?.has('import:program-points'))}
        />
      )}
      <ProgramDetails
        program={details}
        programs={programs.data}
        evidence={evidenceRows}
        onClose={() => setDetailsId(null)}
        onStart={start}
        starting={Boolean(starting)}
        application={details ? latestApplicationFor(applications.data, details.id) : null}
        onFileEvidence={fileEvidence}
        filing={filing}
      />
    </div>
  );
}
