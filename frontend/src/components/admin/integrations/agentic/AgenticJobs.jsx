/**
 * The queue: every Agentic AI job the server lists (no prompts), with its
 * state, its tries, how often a worker handed it back (releases) and when a
 * worker last took it. A queued job can be cancelled; a finished one can be
 * queued again.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { describeAge } from '@/lib/status';
import { cancelAgenticJob, requeueAgenticJob } from '@/lib/agenticApi';
import {
  AGENTIC_LABEL,
  canCancelJob,
  canRequeueJob,
  jobState,
  taskLabelOf,
} from '@/lib/agenticView';

function JobActions({ job, busy, onCancel, onRequeue }) {
  return (
    <div className="flex gap-2">
      {canCancelJob(job) ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onCancel(job)}>
          Cancel
        </Button>
      ) : null}
      {canRequeueJob(job) ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onRequeue(job)}>
          Queue again
        </Button>
      ) : null}
    </div>
  );
}

function JobRow({ job, taskLabel, busy, onCancel, onRequeue }) {
  const state = jobState(job);
  const claimed = describeAge(job.lastClaimedAt);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={{ label: state.label, tone: state.tone, help: state.sentence }}
            size="xs"
          />
          <span className="text-sm font-medium">{taskLabel}</span>
          {job.status === 'succeeded' ? (
            <span className="text-sm text-muted-foreground">{AGENTIC_LABEL}</span>
          ) : null}
        </div>
        <p className="mb-0 text-sm text-muted-foreground">
          {state.sentence} Queued{' '}
          {describeAge(job.queuedAt || job.createdAt) || 'at an unknown time'}; tries{' '}
          {job.attempts || 0}, handed back {job.releases || 0}
          {claimed ? `, last taken ${claimed}` : ''}.
        </p>
      </div>
      <JobActions job={job} busy={busy} onCancel={onCancel} onRequeue={onRequeue} />
    </li>
  );
}

export default function AgenticJobs({ status, jobs, jobsError, busyIds, run }) {
  const cancel = (job) =>
    run(`job:${job.id}`, () => cancelAgenticJob(job.id), {
      failedTitle: 'The job was not cancelled',
    });
  const requeue = (job) =>
    run(`job:${job.id}`, () => requeueAgenticJob(job.id), {
      failedTitle: 'The job was not queued again',
    });
  return (
    <section className="space-y-2" aria-label="Agentic AI jobs">
      <h4 className="text-base font-semibold mb-0">Jobs</h4>
      {jobsError ? (
        <p className="text-sm text-bad" role="status">
          {jobsError} The list is empty because the read failed, not because nothing is queued.
        </p>
      ) : null}
      {!jobsError && jobs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No jobs yet.</p>
      ) : null}
      <ul className="space-y-2 pl-0">
        {jobs.map((job) => (
          <JobRow
            key={job.id}
            job={job}
            taskLabel={taskLabelOf(status, job.task)}
            busy={busyIds.has(`job:${job.id}`)}
            onCancel={cancel}
            onRequeue={requeue}
          />
        ))}
      </ul>
    </section>
  );
}
