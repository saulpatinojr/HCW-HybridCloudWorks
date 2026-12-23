/**
 * Sources (#573): where rows come from. Sessionize — when it was last read,
 * what a sync would change, and "Sync from Sessionize" — "Import .ics", which
 * adds talks from a calendar file (#2162), and manual entries,
 * the stored-only rows no Sessionize event matches, with "Manual Entry".
 *
 * The sync's rules and the manual entry form are the one-scroll page's,
 * unchanged. What is new is saying, before a sync, which events it would
 * create and which records it would fill in, so a Sessionize change shows up
 * here rather than only after the button is pressed.
 */

import React, { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Download, Loader2, Plus } from 'lucide-react';
import EventForm from './EventForm';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { ManualEntriesTable, TableGroupHeading } from './EventTables';
import {
  Dismissible,
  EditorNotices,
  ReadsStatus,
  RefreshButton,
  allLanded,
  refreshAll,
} from './TabParts';
import { canListRows } from './SessionsTab';
import { syncDifferences } from './eventModel';
import DuplicatePrompts from './DuplicatePrompts';
import { duplicatePairs } from './eventDuplicates';
import useEventMerge from './useEventMerge';
import { IcsImportButton, IcsImportNotices } from './IcsImport';
import useIcsImport from './useIcsImport';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function SyncResult({ result, onDismiss }) {
  return (
    <Dismissible tone="success" onDismiss={onDismiss}>
      Sync complete — <strong>{result.created}</strong> new row
      {result.created !== 1 ? 's' : ''} created, <strong>{result.patched}</strong> existing row
      {result.patched !== 1 ? 's' : ''} filled in (empty fields only),{' '}
      <strong>{result.skipped}</strong> already complete.
    </Dismissible>
  );
}

function NameList({ title, events }) {
  if (events.length === 0) return null;
  return (
    <div>
      <p className="mb-0 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {events.map((se) => (
          <li key={se.id} className="break-words">
            {se.name} <span className="text-xs text-muted-foreground">#{se.id}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SessionizeSource({ sessionize, stored }) {
  const { toCreate, toPatch } = syncDifferences(sessionize.data, stored.data);
  const readAt = sessionize.loadedAt ? sessionize.loadedAt.toLocaleTimeString() : null;
  if (sessionize.error) {
    // Nothing to compare against: the sync button is disabled above, and the
    // stored rows are all listed as manual entries below until Sessionize answers.
    return (
      <section className="space-y-3 rounded-xl border border-border p-4">
        <TableGroupHeading>Sessionize</TableGroupHeading>
        <p className="text-sm text-muted-foreground last:mb-0">
          Sessionize could not be read, so this page cannot say what a sync would change. Every
          stored row is listed below meanwhile.
        </p>
      </section>
    );
  }
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <TableGroupHeading>Sessionize</TableGroupHeading>
      <p className="text-sm text-muted-foreground">
        {plural(sessionize.data.length, 'event')} read live from Sessionize
        {readAt ? ` at ${readAt}` : ''}.
      </p>
      {toCreate.length === 0 && toPatch.length === 0 ? (
        <p className="text-sm last:mb-0">
          Stored records match Sessionize: a sync would change nothing.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            A sync would create {plural(toCreate.length, 'record')} and fill empty fields on{' '}
            {plural(toPatch.length, 'record')}.
          </p>
          <NameList title="New in Sessionize" events={toCreate} />
          <NameList title="Stored, with empty fields Sessionize can fill" events={toPatch} />
        </div>
      )}
    </section>
  );
}

/** The question about entries that look like one event, over the table they are in. */
function ManualDuplicates({ entries, stored, editor, percent }) {
  const merge = useEventMerge(stored, { isOwner: editor.isOwner });
  const pairs = useMemo(() => duplicatePairs({ talks: entries, percent }), [entries, percent]);
  return <DuplicatePrompts pairs={pairs} merge={merge} editor={editor} />;
}

function ManualSource({ rows, stored, editor, sessionizeDown, percent }) {
  const title = sessionizeDown ? 'Stored rows' : 'Manual entries';
  return (
    <section className="space-y-3">
      {/* Was "Manual Entries — Stored Only" (#1951: three words at most);
          what "stored only" meant is behind the question mark. */}
      <SectionHeading
        as="h2"
        className="uppercase tracking-wide text-muted-foreground"
        title={title}
        aside={` (${rows.manualEntries.length})`}
      >
        {sessionizeDown
          ? 'Every stored row, listed here while Sessionize cannot be read.'
          : 'Stored rows that no Sessionize event matches: talks you added yourself with Manual Entry. They are kept only on this site.'}
      </SectionHeading>
      <ManualDuplicates
        entries={rows.manualEntries}
        stored={stored}
        editor={editor}
        percent={percent}
      />
      {rows.manualEntries.length > 0 ? (
        <ManualEntriesTable rows={rows.manualEntries} editor={editor} />
      ) : (
        <p className="text-sm text-muted-foreground last:mb-0">
          No manual entries. Add one for a session Sessionize does not list.
        </p>
      )}
    </section>
  );
}

function SourcesToolbar({ reads, sync, editor, icsImport }) {
  const busy = reads.some((read) => read.pending);
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <RefreshButton onClick={() => refreshAll(reads)} busy={busy} disabled={sync.syncing} />
      <Button
        variant="outline"
        size="sm"
        onClick={sync.sync}
        // Gate on the reads having landed, not on rows existing: an empty store
        // is exactly when the first sync has everything to create.
        disabled={busy || sync.syncing || !allLanded(reads)}
        title="Create stored records for any new Sessionize events — existing records are never touched"
      >
        {sync.syncing ? (
          <Loader2 className="h-4 w-4 animate-spin mr-1" />
        ) : (
          <Download className="h-4 w-4 mr-1" />
        )}
        Sync from Sessionize
      </Button>
      <IcsImportButton icsImport={icsImport} disabled={busy || sync.syncing} />
      <Button size="sm" onClick={editor.openManual}>
        <Plus className="h-4 w-4 mr-1" />
        Manual Entry
      </Button>
    </div>
  );
}

export default function SourcesTab({ data, editor, sync, settings }) {
  const { sessionize, stored } = data;
  const reads = [sessionize, stored];
  const icsImport = useIcsImport(stored);
  return (
    <div className="space-y-4">
      <SourcesToolbar reads={reads} sync={sync} editor={editor} icsImport={icsImport} />
      <IcsImportNotices icsImport={icsImport} />
      {sync.error && <Dismissible onDismiss={sync.dismissError}>{sync.error}</Dismissible>}
      {sync.result && <SyncResult result={sync.result} onDismiss={sync.dismissResult} />}
      <EditorNotices editor={editor} />
      {editor.isOpen && <EventForm editor={editor} />}
      <ReadsStatus reads={reads} label="sources" />
      {canListRows(sessionize, stored) && (
        <div className="space-y-4">
          <SessionizeSource sessionize={sessionize} stored={stored} />
          <ManualSource
            rows={data.rows}
            stored={stored}
            editor={editor}
            sessionizeDown={Boolean(sessionize.error)}
            percent={settings.values.match}
          />
        </div>
      )}
    </div>
  );
}
