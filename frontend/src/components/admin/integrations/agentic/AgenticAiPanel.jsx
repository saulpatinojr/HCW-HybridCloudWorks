/**
 * The Agentic AI box on its Services card (ADR 0052, section 10). Agentic AI
 * is a model on the owner's own computer: the site queues work, and a small
 * program there (the worker) asks the site for it, runs it and sends back a
 * draft. The site cannot reach that computer, so this box shows what the
 * worker last told the site, the engine each task runs on, the worker token
 * and the queue.
 *
 * Against a server from before Agentic AI (the status route answers 404) it
 * says so and offers nothing, as the ADR asks.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, RefreshCw } from 'lucide-react';
import { SERVER_TOO_OLD } from '@/lib/agenticApi';
import useAgentic from './useAgentic';
import useAgenticWrite from './useAgenticWrite';
import AgenticStatusSummary from './AgenticStatusSummary';
import AgenticEnginePicker from './AgenticEnginePicker';
import AgenticTokens from './AgenticTokens';
import AgenticJobs from './AgenticJobs';

function Notice({ children, onRetry }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" role="status">
        {children}
      </p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export default function AgenticAiPanel() {
  const agentic = useAgentic();
  const { busyIds, run, toast } = useAgenticWrite(agentic.refresh);

  if (!agentic.loaded) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading Agentic AI…
      </p>
    );
  }
  if (agentic.tooOld) return <Notice>{SERVER_TOO_OLD}</Notice>;
  if (agentic.error) return <Notice onRetry={agentic.refresh}>{agentic.error}</Notice>;

  const shared = { status: agentic.status, busyIds, run };
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <AgenticStatusSummary status={agentic.status} now={agentic.readAt ?? undefined} />
        <Button
          size="sm"
          variant="ghost"
          onClick={agentic.refresh}
          aria-label="Read Agentic AI again"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <AgenticEnginePicker {...shared} showEngines={agentic.showEngines} />
      <AgenticTokens {...shared} toast={toast} />
      <AgenticJobs
        status={agentic.status}
        jobs={agentic.jobs}
        jobsError={agentic.jobsError}
        busyIds={busyIds}
        run={run}
      />
    </div>
  );
}
