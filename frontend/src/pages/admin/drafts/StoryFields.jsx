/**
 * The owner's side of an article: four optional questions and, for the owner's
 * own account, their Second Brain notes. These are the only places the writer
 * may take a personal detail from.
 */
import React, { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { brainApi } from '@/lib/brainApi';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import { MAX_ANSWER_CHARS, MAX_NOTES, STORY_QUESTIONS } from './writerModel';

/** The owner's notes, newest first, a page at a time. */
function useNotes(enabled) {
  const [state, setState] = useState({ items: [], after: null, loading: enabled, error: null });
  // A new object each time, so a page that failed can be asked for again.
  const [page, setPage] = useState({ after: null });
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    brainApi
      .list({ type: 'note', after: page.after })
      .then(({ items = [], after = null }) => {
        if (live)
          setState((prev) => ({
            items: page.after ? [...prev.items, ...items] : items,
            after,
            loading: false,
            error: null,
          }));
      })
      .catch(() => {
        if (live)
          setState((prev) => ({ ...prev, loading: false, error: 'Your notes could not be read.' }));
      });
    return () => {
      live = false;
    };
  }, [enabled, page]);
  const more = () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    setPage({ after: state.after });
  };
  return { ...state, more };
}

function NotePicker({ picked, onChange }) {
  const findId = useId();
  const [find, setFind] = useState('');
  const { items, after, loading, error, more } = useNotes(true);
  const wanted = find.trim().toLowerCase();
  const shown = items.filter((note) =>
    `${note.title || ''} ${note.excerpt || ''}`.toLowerCase().includes(wanted)
  );
  // A note picked earlier may be further down than what is loaded.
  const unseen = picked.filter((id) => !items.some((note) => note.id === id)).length;
  const toggle = (id) =>
    onChange(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">
        Second Brain notes ({picked.length} of {MAX_NOTES})
      </legend>
      <Label htmlFor={findId} className="sr-only">
        Find a note
      </Label>
      <Input
        id={findId}
        value={find}
        onChange={(event) => setFind(event.target.value)}
        placeholder="Find a note"
        // Enter here looks for a note; it must not send the form it sits in.
        onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
      />
      <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
        {shown.map((note) => (
          <li key={note.id}>
            <label className="flex items-start gap-2 [overflow-wrap:anywhere] text-base">
              <input
                type="checkbox"
                className="mt-1 shrink-0"
                checked={picked.includes(note.id)}
                disabled={!picked.includes(note.id) && picked.length >= MAX_NOTES}
                onChange={() => toggle(note.id)}
              />
              {note.title || 'Untitled'}
            </label>
          </li>
        ))}
        {!shown.length && !loading && !error && (
          <li className="text-sm text-muted-foreground">No note matches.</li>
        )}
      </ul>
      {error && (
        <p role="alert" className="mb-0 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {after && (
          <Button type="button" size="sm" variant="outline" onClick={more} disabled={loading}>
            Show older notes
          </Button>
        )}
        {unseen > 0 && !loading && (
          <Button type="button" size="sm" variant="outline" onClick={() => onChange([])}>
            Clear picked notes ({unseen} not shown)
          </Button>
        )}
      </div>
    </fieldset>
  );
}

/**
 * @param {{
 *   story: { answers: Record<string, string>, noteIds: string[] },
 *   onStory: (story: object) => void,
 * }} props
 */
export default function StoryFields({ story, onStory }) {
  const { answers, noteIds } = story;
  const base = useId();
  const { enabled, aiEnabled } = useBrainAccess();
  return (
    <div className="space-y-3">
      <p className="mb-0 text-sm text-muted-foreground">
        All optional. The writer uses only this for anything personal. Leave it empty and the
        article tells no personal story. It goes to Microsoft Foundry and to no other AI service.
      </p>
      {STORY_QUESTIONS.map(([key, question]) => (
        <div key={key} className="space-y-1">
          <Label htmlFor={`${base}-${key}`}>{question}</Label>
          <Textarea
            id={`${base}-${key}`}
            rows={2}
            maxLength={MAX_ANSWER_CHARS}
            value={answers[key] || ''}
            onChange={(event) =>
              onStory({ ...story, answers: { ...answers, [key]: event.target.value } })
            }
          />
        </div>
      ))}
      {enabled && aiEnabled !== false && (
        <NotePicker picked={noteIds} onChange={(ids) => onStory({ ...story, noteIds: ids })} />
      )}
    </div>
  );
}
