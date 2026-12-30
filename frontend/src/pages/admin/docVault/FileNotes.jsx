/**
 * What "Write notes with AI" shows in the Edit form of a stored file: the
 * button beside the Notes box, the line that says what happened, and, when
 * the box already holds the owner's own text, the suggested notes with
 * "Replace my notes" and "Add below". State: useFileNotes.js.
 */
import React from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ModelIndicator from '@/components/admin/shared/ModelIndicator';

/** The button. Off while its request is out; nothing else in the form waits for it. */
export function WriteNotesButton({ notes, disabled = false }) {
  if (!notes?.available) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={notes.press}
      disabled={notes.busy || disabled}
      aria-describedby="doc-form-notes-about"
      className="gap-1"
    >
      {notes.busy ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Sparkles className="h-4 w-4" aria-hidden="true" />
      )}
      {notes.busy ? 'Reading the file…' : 'Write notes with AI'}
    </Button>
  );
}

/** Under the Notes box: what the button does, what the last press did, and the suggestion when there is one. */
export function NotesOutcome({ notes }) {
  if (!notes?.available) return null;
  const { message, suggestion } = notes;
  return (
    <div className="space-y-2">
      <p id="doc-form-notes-about" className="text-sm text-muted-foreground">
        Write notes with AI reads the stored file and suggests short notes: what it is, who issued
        it, its dates and numbers, and anything that expires. Nothing is saved until you press Save
        changes.
      </p>
      <ModelIndicator task="documentNotes" />
      {message && (
        <p
          role={message.tone === 'failed' ? 'alert' : 'status'}
          className={`text-sm ${message.tone === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {message.words}
        </p>
      )}
      {suggestion && (
        <section
          aria-label="Suggested notes"
          className="space-y-2 rounded-md border bg-muted/30 p-3"
        >
          <h3 className="type-card-title">Suggested notes</h3>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">
            {suggestion}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={notes.replace}>
              Replace my notes
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={notes.addBelow}>
              Add below
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={notes.dismiss}>
              Dismiss
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
