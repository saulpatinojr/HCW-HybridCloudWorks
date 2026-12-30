/**
 * Study sparks (#2436, design section 4): one line each, at most 280
 * characters, saved one at a time by their own route so two tabs both land.
 * Longer writing belongs in the Second Brain, and the box says so: the
 * tracker keeps only the last day studied, topic tags and these one-liners.
 * Beside each spark a link starts a note there from it, or opens the note it
 * was written up in (lib/brainCapture.js).
 */
import React, { useId, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminLink from '@/components/admin/shared/AdminLink';
import { navItemById } from '@/config/adminNav';
import { certCapture } from '@/lib/brainCapture';
import { LIMITS } from './trackerModel';

const SECOND_BRAIN = navItemById('second-brain');

/** The note a spark was written up in, or the way to start one. Nothing is saved by the link. */
function SparkNote({ record, spark }) {
  if (spark.brainNoteRef) {
    return (
      <AdminLink to={`/admin/second-brain?item=${encodeURIComponent(spark.brainNoteRef)}`}>
        Open its note<span className="sr-only">: spark of {spark.day}</span>
      </AdminLink>
    );
  }
  return (
    <AdminLink {...certCapture(record, spark)}>
      Write it up<span className="sr-only">: spark of {spark.day}</span>
    </AdminLink>
  );
}

/** `record` is the open record, for the links to the Second Brain; without it none is drawn. */
export default function StudySparks({ record = null, sparks, onAdd, onRemove, busy }) {
  const id = useId();
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState('');
  const newestFirst = [...(sparks || [])].sort((a, b) =>
    String(b.day).localeCompare(String(a.day))
  );
  const left = LIMITS.sparkText - text.length;

  const add = async (event) => {
    event.preventDefault();
    const spark = { text: text.trim(), ...(minutes ? { minutes: Number(minutes) } : {}) };
    if (!spark.text) return;
    const answer = await onAdd(spark);
    if (answer) {
      setText('');
      setMinutes('');
    }
  };

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <h3 id={`${id}-title`} className="type-card-title text-foreground">
        Study sparks
      </h3>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        One line about a study session: what clicked, what to look at again. Longer writing goes in
        the{' '}
        {SECOND_BRAIN ? <AdminLink to={SECOND_BRAIN.to}>Second Brain</AdminLink> : 'Second Brain'},
        not here. After an exam, write nothing the exam&apos;s confidentiality rules forbid.
      </p>
      {record && (
        <p className="text-sm">
          <AdminLink {...certCapture(record)}>
            Start a note in the Second Brain about this certification
          </AdminLink>
          <span className="block text-muted-foreground">
            An agent key that you allow to read the Second Brain can read a note you save there. No
            key can read this page.
          </span>
        </p>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1 space-y-1">
          <label htmlFor={`${id}-text`} className="text-sm font-medium">
            Add a spark
          </label>
          <Input
            id={`${id}-text`}
            value={text}
            maxLength={LIMITS.sparkText}
            aria-describedby={`${id}-hint ${id}-left`}
            onChange={(e) => setText(e.target.value)}
          />
          <p id={`${id}-left`} className="text-xs text-muted-foreground">
            {left} of {LIMITS.sparkText} characters left
          </p>
        </div>
        <div className="w-28 space-y-1">
          <label htmlFor={`${id}-minutes`} className="text-sm font-medium">
            Minutes
          </label>
          <Input
            id={`${id}-minutes`}
            type="number"
            min={1}
            max={LIMITS.sparkMinutes}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </div>
        <Button type="submit" size="sm" disabled={busy || !text.trim()} className="gap-1">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add spark
        </Button>
      </form>
      {newestFirst.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sparks yet.</p>
      ) : (
        <ul className="space-y-1" aria-label="Sparks">
          {newestFirst.map((spark) => (
            <li
              key={spark.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
            >
              <span className="min-w-0 break-words">
                <span className="font-medium">{spark.day}</span>
                {spark.minutes ? ` · ${spark.minutes} min` : ''} · {spark.text}
                {record && (
                  <span className="mt-1 block text-xs">
                    <SparkNote record={record} spark={spark} />
                  </span>
                )}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onRemove(spark.id)}
                disabled={busy}
                aria-label={`Remove the spark of ${spark.day}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
