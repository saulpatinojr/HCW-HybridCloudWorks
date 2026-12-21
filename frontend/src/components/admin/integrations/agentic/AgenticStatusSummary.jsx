/**
 * The top of the Agentic AI card: the light, when the worker computer last
 * asked for work, the model it has loaded, the queue and the last job.
 */
import React from 'react';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { describeAge } from '@/lib/status';
import { agenticLight, jobState, newestWorker } from '@/lib/agenticView';

const NONE = 'not yet';

function Row({ term, children }) {
  return (
    <div>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="mb-0 break-words">{children}</dd>
    </div>
  );
}

function lastJobText(lastJob) {
  if (!lastJob) return NONE;
  const age = describeAge(lastJob.finishedAt);
  return `${jobState(lastJob).label} (${lastJob.task})${age ? `, ${age}` : ''}`;
}

/** `now` is when the status was read, so the light and the ages agree with it. */
export default function AgenticStatusSummary({ status, now }) {
  const light = agenticLight(status, now);
  const worker = newestWorker(status?.workers);
  const depth = Number(status?.queue?.depth) || 0;
  const oldest = describeAge(status?.queue?.oldestQueuedAt, now);
  return (
    <div className="space-y-2" data-testid="agentic-status">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge
          status={{ label: light.label, tone: light.tone, help: light.sentence }}
          size="xs"
        />
        <span className="text-sm text-muted-foreground">{light.sentence}</span>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <Row term="Last seen">{describeAge(worker?.lastSeenAt, now) || NONE}</Row>
        <Row term="Model loaded">{worker?.model || NONE}</Row>
        <Row term="Worker version">{worker?.workerVersion || NONE}</Row>
        <Row term="Queue">
          {depth ? `${depth} queued, oldest ${oldest || 'just now'}` : 'Nothing queued'}
        </Row>
        <Row term="Last job">{lastJobText(status?.lastJob)}</Row>
      </dl>
    </div>
  );
}
