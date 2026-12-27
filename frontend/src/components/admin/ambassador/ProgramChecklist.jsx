/**
 * A program's checklist, drawn on its card and in its details dialog, and
 * the editor for it on Settings. The rules are in programChecklist.js.
 */
import React from 'react';
import { Circle, CircleCheck, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TextField } from './Parts';
import { checklistOf, checklistProgress } from './programChecklist';

/** The steps with a mark each, under a count; nothing for a program without any. */
export default function ProgramChecklist({ program }) {
  const items = checklistOf(program);
  if (items.length === 0) return null;
  const { done, total } = checklistProgress(items);
  return (
    <div data-testid="program-checklist">
      <p className="mb-1 text-xs font-medium">
        Checklist: {done} of {total} done
      </p>
      <ul className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2" aria-label="Checklist">
        {items.map((item) => {
          const Mark = item.done ? CircleCheck : Circle;
          return (
            <li key={item.id} className="flex min-w-0 items-start gap-1.5">
              <Mark
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className={`min-w-0 break-words ${item.done ? 'text-muted-foreground' : ''}`}>
                <span className="sr-only">{item.done ? 'Done: ' : 'To do: '}</span>
                {item.label}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The Settings editor: a tick, a label and a remove button for each step. */
export function ChecklistEditor({ rows, onChange }) {
  const update = (index, patch) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium">Checklist</legend>
      <p className="text-xs text-muted-foreground">
        Steps to tick off by hand, shown on the program&apos;s card. They do not change the
        readiness score or the program state.
      </p>
      {rows.map((item, index) => (
        <div key={index} className="flex items-end gap-3">
          <label className="flex h-10 shrink-0 items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={item.done}
              aria-label={`Checklist item ${index + 1} done`}
              onChange={(event) => update(index, { done: event.target.checked })}
            />
            Done
          </label>
          <TextField
            id={`checklist-${index}-label`}
            label={`Item ${index + 1}`}
            value={item.label}
            onChange={(label) => update(index, { label })}
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-destructive"
            aria-label={`Remove checklist item ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...rows, { id: '', label: '', done: false }])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add item
      </Button>
    </fieldset>
  );
}
