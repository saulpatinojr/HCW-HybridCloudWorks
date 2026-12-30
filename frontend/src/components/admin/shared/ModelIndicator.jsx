/**
 * ModelIndicator: one small line beside an AI button that says which
 * provider and model would answer right now, before the button is pressed.
 *
 *   Deep review: Claude, claude-sonnet-5-6 answers now (the first choice). Change
 *
 * `task` is the AI task the feature calls (functions/src/lib/ai/tasks.js).
 * The line starts with the task's name: a feature that runs two tasks places
 * two indicators, one for each. It is the server's own answer (taskModel.js),
 * read once and shared, and it draws nothing at all when there is no answer:
 * an older server, a reader below the editor role, a failed read or a task
 * that is not connected. A feature never depends on it.
 *
 * WHILE THE FIRST READ IS OUT the line's height is held, so what is under it
 * does not move when the words arrive. Once the shared read has answered,
 * every later line is drawn at once from what is known.
 *
 * "Change" goes to the Tasks tab through the admin's own link, so the page
 * is not loaded again and text typed on it is not lost; it is named for its
 * task, so nine of them on a screen reader are not all called "Change".
 *
 * Admin pages only. A public page never names a provider or a model.
 */
import React, { useEffect, useState } from 'react';
import { tabHref } from '@/components/admin/ai-engine/tabs';
import { cn } from '@/lib/utils';
import AdminLink from './AdminLink';
import { knownTaskModels, readTaskModels, taskModelOf, taskModelWords } from './taskModel';

/**
 * What the shared read says about `task`: `{ pending }` is true only until
 * the first answer of the page, and `found` is null when there is nothing
 * to say.
 */
export function useTaskModel(task) {
  const [state, setState] = useState(() => {
    const { known, value } = knownTaskModels();
    return { pending: !known, found: known ? taskModelOf(value, task) : null };
  });
  useEffect(() => {
    let current = true;
    readTaskModels().then((effective) => {
      if (current) setState({ pending: false, found: taskModelOf(effective, task) });
    });
    return () => {
      current = false;
    };
  }, [task]);
  return state;
}

/** One line's height, held while the first read is out. */
const LINE = 'min-h-6 text-sm text-muted-foreground last:mb-0';

/**
 * @param {object} props
 * @param {string} props.task  the AI task this feature calls
 * @param {string} [props.className]
 */
export default function ModelIndicator({ task, className }) {
  const { pending, found } = useTaskModel(task);
  if (pending) return <p className={cn(LINE, className)} aria-hidden="true" />;
  if (!found) return null;
  return (
    <p
      className={cn(LINE, className)}
      data-testid={`model-indicator-${task}`}
      data-standing={found.standing}
    >
      {taskModelWords(found)}{' '}
      <AdminLink to={tabHref('routing')} aria-label={`Change who answers ${found.label}`}>
        Change
      </AdminLink>
    </p>
  );
}
