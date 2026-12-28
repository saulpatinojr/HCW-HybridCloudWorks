/**
 * Small pieces the Speaking Events Hub's tabs share (#573): the refresh
 * button, a dismissible notice, and the loading and error states of the reads
 * a tab depends on. Loading and error panels are the Integrations Hub's
 * (TabLoading / TabError), so every hub reads the same.
 */

import React from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, RefreshCw, X } from 'lucide-react';
import PublishSnapshotButton from '@/components/admin/PublishSnapshotButton';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';

export function RefreshButton({ onClick, busy, disabled, children = 'Refresh' }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={busy || disabled}>
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin mr-1" />
      ) : (
        <RefreshCw className="h-4 w-4 mr-1" />
      )}
      {children}
    </Button>
  );
}

export function Dismissible({ tone = 'error', onDismiss, children }) {
  const toneClass =
    tone === 'error'
      ? 'text-destructive bg-destructive/10'
      : 'bg-ok-soft text-ok border border-ok-border';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`text-sm rounded-lg px-4 py-2 flex items-center justify-between gap-3 ${toneClass}`}
    >
      <span>{children}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * "Saved.", and what a visitor gets now. The public page shows a change once
 * it is published, so the button that does it is right here.
 */
function SavedNotice({ saved, onDismiss }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl bg-soft p-4 text-on-soft"
    >
      <p className="m-0 min-w-0 flex-1 basis-64">
        {saved.shown ? (
          <>
            <b>Saved.</b> Publish to show the change on your Speaking page.
          </>
        ) : (
          <>
            <b>Saved.</b> This talk stays off your site.
          </>
        )}
      </p>
      <PublishSnapshotButton label="Publish" onPublished={onDismiss} />
      <Button type="button" variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Dismiss">
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * What the talk editor has to say above a tab's lists: a failed write, and
 * the note that a save went through but part of it was not kept (a session's
 * status against a server that does not store one yet). Each can be dismissed.
 */
export function EditorNotices({ editor }) {
  return (
    <>
      {editor.saved && <SavedNotice saved={editor.saved} onDismiss={editor.clearSaved} />}
      {editor.error && <Dismissible onDismiss={editor.clearError}>{editor.error}</Dismissible>}
      {editor.quick?.error && (
        <Dismissible onDismiss={editor.quick.clearError}>{editor.quick.error}</Dismissible>
      )}
      {editor.notice && <Dismissible onDismiss={editor.clearNotice}>{editor.notice}</Dismissible>}
      {editor.eventNotice && (
        <Dismissible tone="ok" onDismiss={editor.clearEventNotice}>
          {editor.eventNotice}
        </Dismissible>
      )}
    </>
  );
}

/**
 * The state of the reads a tab needs, or null when every one has landed.
 * Each failing read gets its own panel and its own "Try again", so a stored
 * overrides failure never hides that Sessionize answered, and the reverse.
 */
export function ReadsStatus({ reads, label }) {
  const failed = reads.filter((read) => read.error);
  if (failed.length > 0) {
    return (
      <div className="space-y-2">
        {failed.map((read, index) => (
          // Index as well as message: two reads can fail with the same sentence.
          <TabError key={`${index}-${read.error}`} message={read.error} onRetry={read.refresh} />
        ))}
      </div>
    );
  }
  if (reads.some((read) => read.loading)) return <TabLoading>Loading {label}…</TabLoading>;
  return null;
}

/** True when every read has landed and none failed. */
export const allLanded = (reads) => reads.every((read) => read.loaded && !read.error);

/** Refresh every read; resolves when all have settled. */
export const refreshAll = (reads) => Promise.all(reads.map((read) => read.refresh()));
