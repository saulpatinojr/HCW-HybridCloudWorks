/**
 * ModelIndicator: one small line beside an AI button that says which
 * provider and model would answer right now, before the button is pressed.
 *
 *   Answers now: Claude, claude-sonnet-5-6 (the first choice). Change
 *
 * `task` is the AI task the feature calls (functions/src/lib/ai/tasks.js).
 * The line is the server's own answer (taskModel.js), read once and shared,
 * and it draws nothing at all when there is no answer: an older server, a
 * reader below the editor role, a failed read or a task that is not
 * connected. A feature never depends on it.
 *
 * Admin pages only. A public page never names a provider or a model.
 */
import React, { useEffect, useState } from 'react';
import { tabHref } from '@/components/admin/ai-engine/tabs';
import { cn } from '@/lib/utils';
import { readTaskModels, taskModelOf, taskModelWords } from './taskModel';

/** What the shared read says about `task`, or null until it answers and when it has nothing. */
export function useTaskModel(task) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let current = true;
    readTaskModels().then((effective) => {
      if (current) setFound(taskModelOf(effective, task));
    });
    return () => {
      current = false;
    };
  }, [task]);
  return found;
}

/**
 * @param {object} props
 * @param {string} props.task  the AI task this feature calls
 * @param {string} [props.className]
 */
export default function ModelIndicator({ task, className }) {
  const found = useTaskModel(task);
  if (!found) return null;
  return (
    <p
      className={cn('text-sm text-muted-foreground last:mb-0', className)}
      data-testid={`model-indicator-${task}`}
      data-standing={found.standing}
    >
      {taskModelWords(found)}{' '}
      <a className="underline" href={tabHref('routing')}>
        Change
      </a>
    </p>
  );
}
