/**
 * The caption's AI buttons on Compose, for the engine the owner chose on the
 * Agentic AI card (Integrations, Services, Gen AI; ADR 0052).
 *
 * - Cloud AI: "AI Caption" asks the cloud model and fills the caption at once.
 * - Agentic AI: "Queue for Agentic AI" puts a job in the queue for the model
 *   on the owner's computer. The caption is not filled now: the job's state
 *   is shown, and when the computer has written it the draft appears here
 *   with "Use this caption". "Run on cloud once" asks the cloud model for
 *   this one caption only, without changing the chosen engine.
 *
 * Each caption says which AI wrote it, from the label the server gave.
 * Every button is disabled while its request is out, so a second press
 * cannot queue or ask twice.
 */
import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Cloud, Loader2, Sparkles } from 'lucide-react';
import { postJSON } from '@/lib/api';
import {
  SERVER_TOO_OLD,
  enqueueAgenticJob,
  isAlreadyQueued,
  isServerTooOld,
} from '@/lib/agenticApi';
import { engineChipLabel, isFinishedJob, jobState } from '@/lib/agenticView';
import { platformNamesFor } from './socialView';
import useCaptionEngine, { CAPTION_TASK } from './useCaptionEngine';

const isAgenticChosen = (error) =>
  error?.status === 409 && /^agentic-engine-selected\b/.test(String(error?.message ?? ''));

/** Ask the cloud model for a caption. `once` is the "Run on cloud once" override. */
async function runCloudCaption(ctx, form, once) {
  const { content, accountIds, accounts } = form;
  try {
    const result = await postJSON('generateSocialCaption', {
      contentId: content.id,
      platforms: platformNamesFor(accountIds, accounts),
      title: content.Title || content.title || '',
      summary: content.Summary || content.summary || '',
      sourceUrl: content.sourceUrl || '',
      ...(once ? { engineOverride: 'cloud' } : {}),
    });
    ctx.onCaption(result.caption || '', engineChipLabel(result.aiEngine));
  } catch (error) {
    if (isAgenticChosen(error)) {
      ctx.learnAgentic();
      ctx.toast({
        title: 'Captions are set to Agentic AI',
        description: 'Queue the caption for your computer, or use Run on cloud once.',
      });
      return;
    }
    ctx.toast({
      title: 'Caption generation failed',
      description: error.message,
      variant: 'destructive',
    });
  }
}

/** Queue a caption job for the worker computer. */
async function runQueue(ctx, form) {
  const { content, accountIds, accounts } = form;
  try {
    await enqueueAgenticJob({
      task: CAPTION_TASK,
      contentId: content.id,
      platforms: platformNamesFor(accountIds, accounts),
      accountIds,
    });
    ctx.toast({
      title: 'Queued for Agentic AI',
      description: 'It waits for your computer to fetch it.',
    });
  } catch (error) {
    if (isAlreadyQueued(error)) {
      ctx.toast({
        title: 'Already queued',
        description: 'This page already has a caption job waiting.',
      });
    } else {
      const description = isServerTooOld(error) ? SERVER_TOO_OLD : error.message;
      ctx.toast({ title: 'Could not queue the caption', description, variant: 'destructive' });
    }
  } finally {
    await ctx.refreshWork();
  }
}

/** The job's state for this page, in one line. */
function JobLine({ job }) {
  if (!job) return null;
  const state = jobState(job);
  return (
    <p
      className="mb-0 flex items-center gap-2 text-xs text-muted-foreground"
      role="status"
      data-testid="caption-job"
    >
      <StatusBadge status={{ label: state.label, tone: state.tone, help: state.sentence }} />
      <span>{state.sentence}</span>
    </p>
  );
}

/** The drafts the worker wrote for this page, each with its AI label. */
function AgenticDrafts({ drafts, onUse }) {
  if (drafts.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="Caption drafts from Agentic AI">
      {drafts.map((draft) => (
        <li key={draft.id} className="rounded-lg border border-border p-2 text-xs space-y-1">
          <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium">
            {engineChipLabel(draft.aiEngine) || 'Agentic AI (local)'}
          </span>
          <p className="mb-0 whitespace-pre-wrap">{draft.caption}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => onUse(draft)}
          >
            Use this caption
          </Button>
        </li>
      ))}
    </ul>
  );
}

function BusyIcon({ busy, Icon }) {
  return busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Icon className="h-3 w-3" />;
}

function AgenticButtons({ busy, job, onQueue, onCloudOnce }) {
  const waiting = Boolean(job) && !isFinishedJob(job);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="text-xs h-7 gap-1.5"
        disabled={Boolean(busy) || waiting}
        title={waiting ? 'A caption job for this page is already waiting' : undefined}
        onClick={onQueue}
      >
        <BusyIcon busy={busy === 'queue'} Icon={Sparkles} />
        Queue for Agentic AI
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-xs h-7 gap-1.5"
        disabled={Boolean(busy)}
        onClick={onCloudOnce}
      >
        <BusyIcon busy={busy === 'cloud'} Icon={Cloud} />
        Run on cloud once
      </Button>
    </div>
  );
}

/**
 * `onCaption(text, engineLabel)` fills the caption box. Rendered with
 * `key={content.id}` so a new page starts with nothing in flight.
 */
export default function CaptionAiControls({ content, accountIds, accounts, onCaption }) {
  const { toast } = useToast();
  const { engine, job, drafts, readFailed, refreshWork, learnAgentic } = useCaptionEngine(
    content?.id
  );
  const [busy, setBusy] = useState(null);
  const inFlight = useRef(false);

  const ctx = { toast, onCaption, learnAgentic, refreshWork };
  const form = { content, accountIds, accounts };

  const start = (kind, work) => async () => {
    if (!content || inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  if (engine !== 'agentic') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={start('cloud', () => runCloudCaption(ctx, form, false))}
        disabled={!content || Boolean(busy)}
        className="text-xs h-7 gap-1.5"
      >
        <BusyIcon busy={busy === 'cloud'} Icon={Sparkles} />
        AI Caption
      </Button>
    );
  }

  return (
    <div className="space-y-2" data-testid="caption-agentic">
      <p className="mb-0 text-xs text-muted-foreground">
        Captions are written by Agentic AI on your computer, so they arrive as drafts rather than at
        once.
      </p>
      <AgenticButtons
        busy={busy}
        job={job}
        onQueue={start('queue', () => runQueue(ctx, form))}
        onCloudOnce={start('cloud', () => runCloudCaption(ctx, form, true))}
      />
      <JobLine job={job} />
      {readFailed && (
        <p className="mb-0 text-xs text-destructive" role="status">
          The job or its drafts could not be read just now, so this may be out of date.
        </p>
      )}
      <AgenticDrafts
        drafts={drafts}
        onUse={(draft) => onCaption(draft.caption || '', engineChipLabel(draft.aiEngine))}
      />
    </div>
  );
}
