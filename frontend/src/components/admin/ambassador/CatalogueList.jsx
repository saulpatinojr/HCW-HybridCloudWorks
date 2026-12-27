/**
 * The Program catalogue's table on the Settings tab: a row per program with
 * its order, state and actions, under a small search and filter, and sorted
 * by pressing a column's name (listViews.js says how). SettingsTab.jsx owns
 * the dialogs and what a change does.
 */
import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowDown, ArrowUp, Check, Pencil, Search, Trash2 } from 'lucide-react';
import SettingChip from '@/components/admin/shared/SettingChip';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import EmptyState from '@/components/admin/shared/EmptyState';
import {
  AMBASSADOR_STATUS,
  APPLICATION_STATUSES,
  MEMBERSHIP_STATUS,
  PROGRAM_STATE,
  allowedCorrections,
  allowedTransitions,
  currentState,
  hasLifecycle,
  isProfile,
  latestApplicationFor,
  membershipOf,
  programById,
  programGate,
  sourceLabel,
} from './ambassadorModel';
import DataTable from './DataTable';
import QuietSelect from './QuietSelect';
import { OFFERED, catalogueRows } from './listViews';
import { nextSort } from './tableSort';
import RecordLink from '@/components/admin/shared/RecordLink';
import { applicationHref, programHref } from '@/lib/itemLinks';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { organisationAccent } from '@/lib/organisationLogos';
import { cn } from '@/lib/utils';

/** The catalogue as it is kept: nothing searched, filtered or sorted. */
const CATALOGUE_ORDER = Object.freeze({ text: '', offered: '', sort: null });

const COLUMNS = [
  'Order',
  { id: 'program', label: 'Program' },
  'Requirements',
  'Reminders',
  { id: 'offered', label: 'Offered' },
  { id: 'state', label: 'Program state' },
  { id: 'application', label: 'Application state' },
  '',
];

const ROW_SELECT = 'h-8 rounded-md border border-input bg-background px-2 text-xs';

/** The date a program's state is waiting on, in a few words; '' when there is none. */
function programStateNote(membership) {
  if (!membership) return '';
  if (membership.needsDates) return 'dates missing';
  if (membership.state === 'denied') return `opens ${membership.opens}`;
  if (!membership.due) return '';
  return membership.state === 'expired' ? `ended ${membership.due}` : `until ${membership.due}`;
}

/**
 * The row's program state: worked out by the platform from the application's
 * state and dates, never set here. Under it, the date it is waiting on.
 */
function ProgramStateCell({ program }) {
  const note = programStateNote(program.membership);
  return (
    <div data-testid="program-state">
      <StatusBadge size="xs" status={MEMBERSHIP_STATUS[membershipOf(program)]} />
      {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

/**
 * The row's Application state select. Interested, Preparing and Ready are
 * set by the platform from the completion percentage, so they can be read
 * here and not chosen; the states that can be chosen are the moves the API
 * lists for where the application stands (and, for a decision, the
 * corrections). A program with no application has nothing to set.
 */
function ApplicationStateSelect({ program, application, busy, onChange }) {
  if (!application) {
    return <span className="text-xs text-muted-foreground">No application</span>;
  }
  const value = currentState(application.status);
  const allowed = new Set([...allowedTransitions(application), ...allowedCorrections(application)]);
  return (
    <select
      className={ROW_SELECT}
      aria-label={`Application state for ${program.name}`}
      title={
        hasLifecycle(application)
          ? undefined
          : 'The state can be changed here once the server is updated'
      }
      value={value}
      disabled={busy || allowed.size === 0}
      onChange={(e) => onChange(e.target.value)}
    >
      {APPLICATION_STATUSES.map((s) => (
        <option key={s} value={s} disabled={s !== value && !allowed.has(s)}>
          {AMBASSADOR_STATUS[s].label}
        </option>
      ))}
    </select>
  );
}

/** Requirement evidence types, each once, by their labels; a dash when there are none. */
function evidenceSummary(program) {
  return (
    (program.requirements || [])
      .flatMap((r) => r.evidenceTypes)
      .filter((v, i, a) => a.indexOf(v) === i)
      .map(sourceLabel)
      .join(', ') || '—'
  );
}

/** " · additional to X", with "(opens when held)" until the parent membership is held. */
function gateNote(gate) {
  if (!gate.gated) return false;
  const opens = gate.unlocked ? '' : ' (opens when held)';
  return ` · additional to ${gate.parent.name || gate.parent.id}${opens}`;
}

/**
 * "Enabled" in a program's row: a plain grey chip with a tick. "Disabled"
 * beside it is the shared grey chip with a crossed circle, so the two are
 * told apart by the word and the icon, not by a colour.
 */
function EnabledChip() {
  return <SettingChip status={PROGRAM_STATE.enabled} icon={Check} />;
}

/** What the program's name opens, said on hover and to a screen reader. */
function programLinkTitle(application) {
  if (!application) return 'Open the program’s details';
  return isProfile(application) ? 'Open the profile' : 'Open the application';
}

/**
 * The width of a row's Disable or Re-enable button: room for the longer
 * word, "Re-enable", on one line, and the same for the shorter one.
 */
const TOGGLE_WIDTH = 'w-24';

/** One program's row in the Settings table. */
export function ProgramSettingsRow({
  program,
  index,
  count,
  arranged = false,
  busy,
  gate,
  application,
  onMove,
  onEdit,
  onDelete,
  onPatch,
  onApplicationState,
  onOpen,
}) {
  const disabled = program.enabled === false;
  // The arrows change the catalogue's own order, so they wait while the list
  // is searched, filtered or sorted and that order is not on the screen.
  const orderTitle = arranged ? 'Press Clear above the table to change the order' : undefined;
  // The row's left edge and a soft wash behind the name are in the
  // organisation's own colour; a program that is not offered keeps them,
  // because the colour says whose program it is, not whether it is on.
  const accent = organisationAccent(program.provider, 'org-row');
  return (
    <tr className={cn(accent.className, disabled && 'bg-muted/50')} style={accent.style}>
      <td className="px-4 py-3">
        <div title={orderTitle} className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            aria-label={`Move ${program.name} up`}
            disabled={busy || arranged || index === 0}
            onClick={() => onMove(index, -1)}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            aria-label={`Move ${program.name} down`}
            disabled={busy || arranged || index === count - 1}
            onClick={() => onMove(index, 1)}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
        </div>
      </td>
      <td className="px-4 py-3">
        {/* The name opens the program's application (its profile, once it is
            Accepted or Denied); with no application yet, the program's details. */}
        <div className="flex items-start gap-3">
          <OrganisationLogo name={program.provider} className="mt-0.5" />
          <div className="min-w-0">
            <RecordLink
              className="font-medium"
              href={application ? applicationHref(application.id) : programHref(program.id)}
              title={programLinkTitle(application)}
              onOpen={onOpen}
            >
              {program.name}
            </RecordLink>
            <div className="text-xs text-muted-foreground">
              {program.provider}
              {gateNote(gate)}
            </div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-xs">
        {(program.requirements || []).length} · {evidenceSummary(program)}
      </td>
      <td className="px-4 py-3 text-xs text-muted-foreground">
        {program.reminders?.daysBeforeDeadline ?? 14}d before a deadline ·{' '}
        {program.reminders?.daysBeforeRenewal ?? 30}d before a renewal
      </td>
      <td className="px-4 py-3">
        {disabled ? <StatusBadge size="xs" status={PROGRAM_STATE.disabled} /> : <EnabledChip />}
      </td>
      <td className="px-4 py-3">
        <ProgramStateCell program={program} />
      </td>
      <td className="px-4 py-3">
        <ApplicationStateSelect
          program={program}
          application={application}
          busy={busy}
          onChange={onApplicationState}
        />
      </td>
      <td className="px-4 py-3 text-right">
        {/* The three buttons stay on one line and keep their size in a narrow
            table: the middle one is as wide for "Disable" as for "Re-enable",
            so the buttons line up from row to row. */}
        <div className="flex flex-nowrap justify-end gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 whitespace-nowrap px-2"
            onClick={() => onEdit(program)}
          >
            <Pencil className="mr-1 h-3 w-3" /> Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            className={`h-7 shrink-0 whitespace-nowrap px-2 ${TOGGLE_WIDTH}`}
            disabled={busy}
            onClick={() => onPatch({ enabled: disabled })}
          >
            {disabled ? 'Re-enable' : 'Disable'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 px-2 text-destructive"
            disabled={busy}
            onClick={() => onDelete(program)}
          >
            <Trash2 className="h-3 w-3" />
            <span className="sr-only">Delete {program.name}</span>
          </Button>
        </div>
      </td>
    </tr>
  );
}

/**
 * What a click on the program's name does: open its application when it has
 * one, its details otherwise. Undefined without the hub's navigation, and the
 * name is then an ordinary link.
 */
function programOpener(nav, applications, program) {
  if (!nav) return undefined;
  const application = latestApplicationFor(applications, program.id);
  return application
    ? () => nav.openApplication(application.id)
    : () => nav.openProgram(program.id);
}

/** The quiet line above the catalogue: a search, which programs to show, and the way back. */
function CatalogueTools({ view, arranged, shown, total, onView }) {
  const search = useRef(null);
  // Clear goes away once pressed, so the keyboard's place moves to the search.
  const clear = () => {
    onView(CATALOGUE_ORDER);
    search.current?.focus();
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
        />
        <input
          ref={search}
          type="search"
          aria-label="Search the catalogue"
          placeholder="Search"
          className="h-8 w-44 rounded-md border border-transparent bg-background pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground hover:border-input focus-visible:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={view.text}
          onChange={(event) => onView({ text: event.target.value })}
        />
      </div>
      <QuietSelect
        label="Programs to show"
        value={view.offered}
        onChange={(offered) => onView({ offered })}
        options={OFFERED}
      />
      <span role="status">{arranged ? `${shown} of ${total} shown` : ''}</span>
      {arranged && (
        <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={clear}>
          Clear
        </Button>
      )}
    </div>
  );
}

/** The catalogue's table, with its search, its filter and the columns it can be sorted by. */
export default function CatalogueList({
  hub,
  nav,
  ordered,
  onMove,
  onEdit,
  onDelete,
  onApplicationState,
}) {
  const applications = hub.applications?.data;
  const byId = programById(ordered);
  const [view, setView] = useState(CATALOGUE_ORDER);
  const onView = (change) => setView((current) => ({ ...current, ...change }));
  const arranged = Boolean(view.text.trim() || view.offered || view.sort);
  const rows = catalogueRows(ordered, applications, view);
  return (
    <div className="space-y-2">
      <CatalogueTools
        view={view}
        arranged={arranged}
        shown={rows.length}
        total={ordered.length}
        onView={onView}
      />
      {rows.length === 0 && arranged ? (
        <EmptyState
          compact
          variant="filtered"
          title="No programs match."
          description="Press Clear to see the whole catalogue."
        />
      ) : (
        <DataTable
          columns={COLUMNS}
          sort={view.sort}
          onSort={(id) => onView({ sort: nextSort(view.sort, id) })}
        >
          {rows.map(({ program, application, index }) => (
            <ProgramSettingsRow
              key={program.id}
              program={program}
              index={index}
              count={ordered.length}
              arranged={arranged}
              busy={hub.busyIds.has(program.id) || hub.busyIds.has(application?.id)}
              gate={programGate(program, byId)}
              application={application}
              onMove={onMove}
              onEdit={onEdit}
              onDelete={onDelete}
              onPatch={(change) => hub.writes.patchProgram(program.id, change)}
              onApplicationState={(value) => onApplicationState(program, value)}
              onOpen={programOpener(nav, applications, program)}
            />
          ))}
        </DataTable>
      )}
    </div>
  );
}
