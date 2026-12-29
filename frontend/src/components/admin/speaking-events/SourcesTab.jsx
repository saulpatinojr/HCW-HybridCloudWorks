/**
 * Sources (#573): where talks come from. Sessionize, with when it was last
 * read and what an update would change; "Import .ics", which adds talks from a
 * calendar file (#2162); and the talks added by hand, which Sessionize does
 * not list. The page's own header holds Add a talk and Update from Sessionize.
 *
 * The sync's rules and the manual entry form are the one-scroll page's,
 * unchanged. What is new is saying, before a sync, which events it would
 * create and which records it would fill in, so a Sessionize change shows up
 * here rather than only after the button is pressed.
 */

import React, { useMemo } from 'react';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { TalkRows } from './EventTables';
import { Dismissible, EditorNotices, ReadsStatus, RefreshButton, refreshAll } from './TabParts';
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
      Updated from Sessionize: <strong>{result.created}</strong> new,{' '}
      <strong>{result.patched}</strong> filled in where a field was empty,{' '}
      <strong>{result.skipped}</strong> already complete.
    </Dismissible>
  );
}

function NameList({ title, events }) {
  if (events.length === 0) return null;
  return (
    <div>
      <p className="mb-0 text-sm font-medium text-muted-foreground">{title}</p>
      <ul className="mt-1 list-disc pl-4 text-sm">
        {events.map((se) => (
          <li key={se.id} className="break-words">
            {se.name} <span className="text-sm text-muted-foreground">#{se.id}</span>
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
      <section className="space-y-3 rounded-xl border border-border p-4 md:p-6">
        <h2 className="type-section-title m-0 text-ink">Sessionize</h2>
        <p className="text-sm text-muted-foreground last:mb-0">
          Sessionize could not be read, so this page cannot say what an update would change. Every
          talk kept here is listed below meanwhile.
        </p>
      </section>
    );
  }
  return (
    <section className="space-y-3 rounded-xl border border-border p-4 md:p-6">
      <h2 className="type-section-title m-0 text-ink">Sessionize</h2>
      <p className="text-sm text-muted-foreground">
        {plural(sessionize.data.length, 'event')} read from Sessionize
        {readAt ? ` at ${readAt}` : ''}.
      </p>
      {toCreate.length === 0 && toPatch.length === 0 ? (
        <p className="text-sm last:mb-0">
          Everything matches Sessionize. An update would change nothing.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            An update would add {plural(toCreate.length, 'talk')} and fill empty fields on{' '}
            {plural(toPatch.length, 'talk')}. It never changes what you wrote.
          </p>
          <NameList title="New in Sessionize" events={toCreate} />
          <NameList title="Kept here, with empty fields Sessionize can fill" events={toPatch} />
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
  const title = sessionizeDown ? 'Talks kept here' : 'Added by hand';
  return (
    <section className="space-y-3">
      {/* Was "Manual Entries — Stored Only" (#1951: three words at most);
          what "stored only" meant is behind the question mark. */}
      <SectionHeading
        as="h2"
        className="text-lg"
        title={title}
        aside={` (${rows.manualEntries.length})`}
      >
        {sessionizeDown
          ? 'Every talk kept on this site, listed here while Sessionize cannot be read.'
          : 'Talks you added yourself, which Sessionize does not list. They are kept only on this site.'}
      </SectionHeading>
      <ManualDuplicates
        entries={rows.manualEntries}
        stored={stored}
        editor={editor}
        percent={percent}
      />
      {rows.manualEntries.length > 0 ? (
        <TalkRows label={title} rows={rows.manualEntries} editor={editor} />
      ) : (
        <p className="text-sm text-muted-foreground last:mb-0">
          None yet. Press Add a talk for one Sessionize does not list.
        </p>
      )}
    </section>
  );
}

/** What only this tab offers; adding a talk and updating are the page's own buttons. */
function SourcesToolbar({ reads, sync, icsImport }) {
  const busy = reads.some((read) => read.pending);
  return (
    <div className="flex flex-wrap justify-end gap-3">
      <IcsImportButton icsImport={icsImport} disabled={busy || sync.syncing} />
      <RefreshButton onClick={() => refreshAll(reads)} busy={busy} disabled={sync.syncing} />
    </div>
  );
}

export default function SourcesTab({ data, editor, sync, settings }) {
  const { sessionize, stored } = data;
  const reads = [sessionize, stored];
  const icsImport = useIcsImport(stored);
  return (
    <div className="space-y-4">
      <SourcesToolbar reads={reads} sync={sync} icsImport={icsImport} />
      <IcsImportNotices icsImport={icsImport} />
      {sync.error && <Dismissible onDismiss={sync.dismissError}>{sync.error}</Dismissible>}
      {sync.result && <SyncResult result={sync.result} onDismiss={sync.dismissResult} />}
      <EditorNotices editor={editor} />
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
