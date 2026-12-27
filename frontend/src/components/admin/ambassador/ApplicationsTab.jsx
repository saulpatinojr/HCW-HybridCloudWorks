/**
 * Applications (ADR 0033 §4): one per program, filtered by status and
 * program, sorted by pressing a column's name, with Start application for a
 * program that has none; or, once one is chosen, its window alone, with the
 * way back to the list. The selection is the page's (so the Dashboard and
 * Programs can open one); the filters and the sort are kept here, so they
 * are as they were on the way back.
 */
import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, Plus } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import {
  APPLICATION_STATUSES,
  ambassadorStatusInfo,
  currentState,
  latestApplicationFor,
  programById,
  todayIso,
} from './ambassadorModel';
import ApplicationWorkspace from './ApplicationWorkspace';
import RecordLink from '@/components/admin/shared/RecordLink';
import { applicationHref } from '@/lib/itemLinks';
import DataTable from './DataTable';
import { sortApplications } from './listViews';
import { nextSort } from './tableSort';
import DuplicateApplications from './DuplicateApplications';
import { duplicatePrograms } from './mergeApplications';
import { ReadsStatus, SelectField, allLanded, whenText } from './Parts';

/** Offers the programs that have no application yet; the others are in the list to open. */
function StartForm({ programs, applications, onStart, starting }) {
  const [programId, setProgramId] = useState('');
  const open = programs.filter(
    (p) => p.enabled !== false && !latestApplicationFor(applications, p.id)
  );
  // The one chosen may have been started since, here or in another tab.
  const chosen = open.some((p) => p.id === programId) ? programId : '';
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Start an application"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!chosen) return;
        if (await onStart(chosen)) setProgramId('');
      }}
    >
      <SelectField
        id="start-application-program"
        label="Program"
        value={chosen}
        onChange={setProgramId}
        options={[
          { value: '', label: 'Choose a program…' },
          ...open.map((p) => ({ value: p.id, label: p.name })),
        ]}
        className="min-w-56"
      />
      <Button type="submit" size="sm" disabled={!chosen || starting}>
        {starting ? (
          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
        ) : (
          <Plus className="mr-1 h-3.5 w-3.5" />
        )}
        Start application
      </Button>
    </form>
  );
}

/** The status and program filters above the table. */
function ApplicationFilters({ status, setStatus, programFilter, setProgramFilter, programs }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <SelectField
        id="applications-status-filter"
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          { value: '', label: 'All statuses' },
          ...APPLICATION_STATUSES.map((s) => ({
            value: s,
            label: ambassadorStatusInfo(s).label,
          })),
        ]}
      />
      <SelectField
        id="applications-program-filter"
        label="Program"
        value={programFilter}
        onChange={setProgramFilter}
        options={[
          { value: '', label: 'All programs' },
          ...programs.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
    </div>
  );
}

function ApplicationRow({ application: a, program, today, onOpen }) {
  return (
    <tr className="hover:bg-muted/30">
      <td className="px-4 py-3">
        <RecordLink className="font-medium" href={applicationHref(a.id)} onOpen={onOpen}>
          {program?.name || a.title}
        </RecordLink>
        {a.title && program && <div className="text-xs text-muted-foreground">{a.title}</div>}
      </td>
      <td className="px-4 py-3">
        <StatusBadge size="xs" status={ambassadorStatusInfo(a.status)} />
      </td>
      <td className="px-4 py-3 text-xs text-muted-foreground">
        {whenText(a.submissionDeadline, today)}
      </td>
      <td className="px-4 py-3 text-xs tabular-nums">{(a.evidenceIds || []).length} attached</td>
      <td className="px-4 py-3 text-xs text-muted-foreground">{a.updatedAt?.slice(0, 10)}</td>
      <td className="px-4 py-3 text-right">
        <Button size="sm" variant="outline" onClick={onOpen}>
          Open
        </Button>
      </td>
    </tr>
  );
}

const COLUMNS = [
  { id: 'program', label: 'Program' },
  { id: 'status', label: 'Status' },
  { id: 'deadline', label: 'Deadline' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'updated', label: 'Updated' },
  '',
];

/** The matching applications, or the honest empty state. */
function ApplicationsList({ rows, filtered, byId, nav, today, sort, onSort }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        compact
        variant={filtered ? 'filtered' : 'empty'}
        title={filtered ? 'No applications match these filters.' : 'No applications yet.'}
        description={
          filtered
            ? 'Clear a filter to see the rest.'
            : 'Choose a program above, or start from a card on the Programs tab.'
        }
      />
    );
  }
  return (
    <DataTable columns={COLUMNS} sort={sort} onSort={onSort}>
      {sortApplications(rows, sort, byId).map((a) => (
        <ApplicationRow
          key={a.id}
          application={a}
          program={byId.get(a.programId)}
          today={today}
          onOpen={() => nav.openApplication(a.id)}
        />
      ))}
    </DataTable>
  );
}

export default function ApplicationsTab({ hub, nav, selection }) {
  const { programs, applications, evidence } = hub;
  const reads = [programs, applications, evidence];
  const [status, setStatus] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [sort, setSort] = useState(null);
  const [starting, setStarting] = useState(false);
  const byId = useMemo(() => programById(programs.data), [programs.data]);
  const today = todayIso();

  const rows = useMemo(
    () =>
      applications.data.filter(
        (a) =>
          (!status || currentState(a.status) === status) &&
          (!programFilter || a.programId === programFilter)
      ),
    [applications.data, status, programFilter]
  );
  const selected = applications.data.find((a) => a.id === selection.applicationId) || null;

  const start = async (programId) => {
    setStarting(true);
    const created = await hub.writes.createApplication({ programId });
    setStarting(false);
    if (created) nav.openApplication(created.id);
    return Boolean(created);
  };

  return (
    <div className="space-y-4">
      <SectionHeading as="h2" className="text-base" title="Applications">
        One application per program. It carries on through every renewal. Open it to work its
        checklist, keep its documents, write responses and record the decision; everything here is
        private until you export it.
      </SectionHeading>
      <ReadsStatus reads={reads} label="applications" />
      {allLanded(reads) && selected && (
        <ApplicationWorkspace
          application={selected}
          program={byId.get(selected.programId) || null}
          evidence={evidence.data}
          hub={hub}
          onClose={() => nav.openApplication(null)}
          onOpenProgram={nav.openProgram}
        />
      )}
      {allLanded(reads) && !selected && (
        <>
          <DuplicateApplications
            groups={duplicatePrograms(applications.data, programs.data)}
            hub={hub}
            onMerged={nav.openApplication}
          />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <ApplicationFilters
              status={status}
              setStatus={setStatus}
              programFilter={programFilter}
              setProgramFilter={setProgramFilter}
              programs={programs.data}
            />
            <StartForm
              programs={programs.data}
              applications={applications.data}
              onStart={start}
              starting={starting}
            />
          </div>

          <ApplicationsList
            sort={sort}
            onSort={(id) => setSort((current) => nextSort(current, id))}
            rows={rows}
            filtered={Boolean(status || programFilter)}
            byId={byId}
            nav={nav}
            today={today}
          />
        </>
      )}
    </div>
  );
}
