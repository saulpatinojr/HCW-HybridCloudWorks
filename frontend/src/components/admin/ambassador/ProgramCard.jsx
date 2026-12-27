/**
 * One program of the Programs tab as a card: what it is, its state, its
 * dates or tier, and its buttons. A program with members from day one
 * (membershipModel.js) offers an entry where the others offer an application.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { FileUp, Plus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import {
  MEMBERSHIP_STATUS,
  ambassadorStatusInfo,
  childProgramsOf,
  isHeld,
  isProfile,
  membershipOf,
  upkeepProgress,
  windowState,
} from './ambassadorModel';
import { AdditionalPrograms, ApplicationButton, UpkeepLine, WINDOW_BADGE } from './ProgramParts';
import ProgramChecklist from './ProgramChecklist';
import TierProgress from './TierProgress';
import { MEMBER_BADGE, isMemberFromStart } from './membershipModel';
import { DraftForProgramButton } from './ProgramPipeline';
import { applicationHref, programHref } from '@/lib/itemLinks';
import RecordLink from '@/components/admin/shared/RecordLink';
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
