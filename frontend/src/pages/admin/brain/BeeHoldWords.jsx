import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { beeApi } from '@/lib/brainApi';
import ErrorNote from './ErrorNote';
import { inputClass } from './NoteEditorParts';

const linesOf = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * The owner's private list of names that must stay out (ADR 0058). It opens
 * by itself while the list is empty, because nothing is collected before it
 * has a word.
 */
export default function BeeHoldWords({ words, onSaved }) {
  const [text, setText] = useState(() => words.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  // Open at first only while the list is empty; after that it is the reader's to open and close.
  const [open, setOpen] = useState(!words.length);
  const helpId = useId();
  const changed = linesOf(text).join('\n') !== words.join('\n');
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const answer = await beeApi.saveHoldWords(linesOf(text));
      setText(answer.holdWords.join('\n'));
      onSaved(answer.holdWords);
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="rounded-xl border p-4 md:p-6"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">
        Hold words {words.length ? `(${words.length})` : ': say what must stay out first'}
      </summary>
      <form className="mt-3 space-y-3" onSubmit={save}>
        <p id={helpId} className="text-sm text-muted-foreground">
          One name on each line: every employer and client that must stay out. A voice note with one
          of them is not saved and waits below for you. Nothing is collected until this list has a
          word. Only you can see it. It can’t catch a name that Bee heard as another word.
        </p>
        <label className="block space-y-1 text-base">
          <span>Hold words, one on each line</span>
          <textarea
            className={`${inputClass} min-h-28`}
            aria-describedby={helpId}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={busy || !changed}>
            {busy ? 'Saving…' : 'Save hold words'}
          </Button>
          {saved && (
            <span role="status" className="text-sm">
              Saved. Notes already in your Inbox stay as they are.
            </span>
          )}
        </div>
      </form>
    </details>
  );
}
