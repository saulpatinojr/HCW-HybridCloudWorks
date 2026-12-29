import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { beeApi } from '@/lib/brainApi';
import { inputClass } from './NoteEditorParts';
import { HoldWordNote, beeTime } from './beeParts';

/** The opened conversation: an editable title and summary, and the transcript to read. */
function KeepForm({ found, busy, onKeep, onClose }) {
  const [title, setTitle] = useState(found.title);
  const [summary, setSummary] = useState(found.summary);
  const [includeTranscript, setIncludeTranscript] = useState(false);
  // One id for this form, so a second press after a lost answer saves once.
  const [mutationId] = useState(() => crypto.randomUUID());
  const empty = !title.trim() || (!summary.trim() && !includeTranscript);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onKeep({ title, summary, includeTranscript, mutationId });
      }}
    >
      <HoldWordNote words={found.holdWords} />
      <label className="block space-y-1 text-base">
        <span>Title</span>
        <input
          className={inputClass}
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="block space-y-1 text-base">
        <span>What to save</span>
        <textarea
          className={`${inputClass} min-h-40`}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>
      {found.transcript.length > 0 && (
        <>
          <details className="rounded-xl border p-4">
            <summary className="cursor-pointer text-sm">Read the transcript</summary>
            <div className="mt-3 max-h-96 space-y-2 overflow-y-auto text-sm">
              {found.transcript.map((line, index) => (
                <p key={index} className="break-words">
                  <strong>{line.speaker}:</strong> {line.text}
                </p>
              ))}
            </div>
          </details>
          <label className="flex items-start gap-2 text-base">
            <input
              type="checkbox"
              className="mt-1"
              checked={includeTranscript}
              onChange={(e) => setIncludeTranscript(e.target.checked)}
            />
            <span>
              Save the transcript too. It holds what everyone said, and names spoken aloud stay in
              it.
            </span>
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || empty}>
          {busy ? 'Saving…' : 'Keep'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  );
}

/** One conversation that waits: what Bee says it was about, and the ways out. */
export default function BeeConversation({ item, onKept, onDismissed, onError }) {
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const during = async (work) => {
    setBusy(true);
    onError('');
    try {
      await work();
    } catch (err) {
      onError(err.message);
      setBusy(false);
      return;
    }
    setBusy(false);
  };
  const open = () => during(async () => setFound(await beeApi.conversation(item.id)));
  const keep = (fields) =>
    during(async () => {
      const answer = await beeApi.decideConversation(item.id, 'keep', fields);
      onKept(item, answer.item, answer.already === true);
    });
  const dismiss = () =>
    during(async () => {
      await beeApi.decideConversation(item.id, 'dismiss');
      onDismissed(item);
    });
  return (
    <li className="space-y-3 rounded-xl border bg-card p-4 md:p-6">
      <p className="text-sm text-muted-foreground">
        {beeTime(item.startedAt)}
        {item.minutes ? ` · ${item.minutes} min` : ''}
      </p>
      {found ? (
        <KeepForm found={found} busy={busy} onKeep={keep} onClose={() => setFound(null)} />
      ) : (
        <>
          <p className="break-words">{item.summary || 'Bee wrote no summary for this one.'}</p>
          <HoldWordNote words={item.holdWords} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={open}>
              Review
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
