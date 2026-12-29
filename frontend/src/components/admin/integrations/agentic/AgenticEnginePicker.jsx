/**
 * The engine picker: for each AI task that may be queued, Cloud AI (the
 * cloud models, as today) or Agentic AI (the model on the worker computer).
 * It shows only what the server read back, never what the page last sent,
 * and only a super admin may change it (the server refuses anyone else).
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import RoleGate from '@/components/admin/RoleGate';
import { setAgenticEngine } from '@/lib/agenticApi';
import { ENGINE_CHOICES, engineOf } from '@/lib/agenticView';

const REASON = 'Changing which engine a task runs on needs the super_admin role.';

// The line under the list says what choosing Agentic AI means for a task.
// Each group of engine buttons names it, so it is read with the group.
const ENGINE_HINT_ID = 'agentic-engine-hint';

function TaskRow({ task, engine, busy, onPick }) {
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="min-w-40 text-sm font-medium">{task.label}</span>
      <div
        role="group"
        aria-label={`Engine for ${task.label}`}
        aria-describedby={ENGINE_HINT_ID}
        className="flex flex-wrap gap-2"
      >
        {ENGINE_CHOICES.map((choice) => (
          <RoleGate key={choice.id} minRole="super_admin" reason={REASON}>
            <Button
              type="button"
              size="sm"
              variant={engine === choice.id ? 'default' : 'outline'}
              aria-pressed={engine === choice.id}
              disabled={busy || engine === null}
              onClick={() => engine !== choice.id && onPick(task.id, choice.id)}
            >
              {choice.label}
            </Button>
          </RoleGate>
        ))}
      </div>
    </li>
  );
}

export default function AgenticEnginePicker({ status, busyIds, run, showEngines }) {
  const tasks = Array.isArray(status?.queueableTasks) ? status.queueableTasks : [];
  const pick = (task, engine) =>
    run(`engine:${task}`, () => setAgenticEngine(task, engine), { done: showEngines });
  return (
    <section className="space-y-2" aria-label="Engine per task">
      <h4 className="text-base font-semibold mb-0">Which engine writes each task</h4>
      {status?.engineReadable === false ? (
        <p className="text-sm text-bad" role="status">
          The engine setting could not be read, so it cannot be shown or changed. Those tasks are
          refused until it can be read; nothing falls back to the cloud.
        </p>
      ) : null}
      <ul className="space-y-2 pl-0">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            engine={engineOf(status, task.id)}
            busy={busyIds.has(`engine:${task.id}`)}
            onPick={pick}
          />
        ))}
      </ul>
      <p id={ENGINE_HINT_ID} className="mb-0 text-sm text-muted-foreground">
        Under Agentic AI a task waits for the worker computer, however long that takes, and never
        moves to a cloud model on its own. Its answer is always a draft. While social captions are
        on Agentic AI, auto-posting writes a caption draft instead of scheduling a post.
      </p>
    </section>
  );
}
