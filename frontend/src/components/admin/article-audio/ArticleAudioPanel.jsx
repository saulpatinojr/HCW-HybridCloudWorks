/**
 * What the Audio window of a live article shows: what readers hear now, the
 * newest audio not yet live, and Make audio with what it costs (ADR 0056).
 */
import React, { useState } from 'react';
import { Loader2, Mic, Radio, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import LinkedSentence from '@/components/admin/shared/LinkedSentence';
import PrivateAudio from '@/components/admin/shared/PrivateAudio';
import { formatSeconds } from '@/lib/audioEpisodes';
import { takeRoute, useArticleAudio } from './useArticleAudio';

const count = (value) => (typeof value === 'number' ? value.toLocaleString('en-US') : 'unknown');

/** "2 code blocks and 1 table are skipped with a short spoken note.", or null. */
export function skippedLine({ codeBlocks = 0, tables = 0 } = {}) {
  const parts = [
    codeBlocks && `${codeBlocks} code ${codeBlocks === 1 ? 'block' : 'blocks'}`,
    tables && `${tables} ${tables === 1 ? 'table' : 'tables'}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return `${parts.join(' and ')} skipped, with a short spoken note in place of each.`;
}

/** Whether the plan is known not to cover this reading. */
const planIsShort = ({ plan, text }) =>
  typeof plan.creditsLeft === 'number' && plan.creditsLeft < text.creditsNeeded;

function Take({ contentId, take, title, children }) {
  return (
    <section aria-label={title} className="space-y-2 rounded-xl border border-border p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-card-title mb-0">{title}</h3>
        <span className="text-sm text-muted-foreground">{formatSeconds(take.durationSeconds)}</span>
        {take.outOfDate ? <Badge variant="outline">Audio is out of date</Badge> : null}
      </div>
      <PrivateAudio route={takeRoute(contentId, take.id)} label={title} onDemand />
      {take.outOfDate ? (
        <p className="mb-0 text-sm text-warn">
          The article was edited after this was made. Make the audio again to match it.
        </p>
      ) : null}
      {children}
    </section>
  );
}

function Newest({ contentId, take, busy, act }) {
  return (
    <Take contentId={contentId} take={take} title="Newest audio, not live yet">
      {take.licenceProblem ? (
        <p className="mb-0 text-sm text-warn">
          <LinkedSentence>{take.licenceProblem}</LinkedSentence>
        </p>
      ) : null}
      <Button
        type="button"
        size="sm"
        disabled={Boolean(busy || take.licenceProblem)}
        onClick={() => act('live', take.id)}
      >
        <Radio className="mr-2 h-4 w-4" aria-hidden="true" />
        {busy === 'live' ? 'Putting it live…' : 'Put it live'}
      </Button>
    </Take>
  );
}

function Costs({ status }) {
  const { text, month, plan } = status;
  const skipped = skippedLine(text.leftOut);
  return (
    <div className="space-y-1 text-sm">
      <p className="mb-0">
        Reading this article uses about <strong>{count(text.creditsNeeded)} credits</strong>.
      </p>
      <p className="mb-0 text-sm text-muted-foreground">
        Articles have used {count(month.creditsUsed)} of the {count(month.creditsAllowed)} credits
        you allow them this month.{' '}
        {plan.creditsError
          ? plan.creditsError
          : `Your ElevenLabs plan has ${count(plan.creditsLeft)} left.`}
      </p>
      {skipped ? <p className="mb-0 text-sm text-muted-foreground">{skipped}</p> : null}
    </div>
  );
}

function Make({ status, error, busy, act }) {
  const making = busy === 'make' || status.run?.status === 'making';
  const short = planIsShort(status);
  const label = status.take ? 'Make it again' : 'Make audio';
  return (
    <section
      aria-label="Make audio"
      className="space-y-3 rounded-xl border border-border p-4 md:p-6"
    >
      <Costs status={status} />
      {status.reason && !making ? <p className="mb-0 text-sm text-warn">{status.reason}</p> : null}
      {short ? (
        <p className="mb-0 text-sm text-warn">
          Your ElevenLabs plan does not have enough credits left for this article.
        </p>
      ) : null}
      {status.run?.error && !making && status.run.error !== error ? (
        <p role="alert" className="mb-0 text-sm text-destructive">
          Last try: {status.run.error}
        </p>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant={status.take ? 'outline' : 'default'}
        disabled={Boolean(busy || making || short || !status.canMake)}
        onClick={() => act('make')}
      >
        {making ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Mic className="mr-2 h-4 w-4" aria-hidden="true" />
        )}
        {making ? 'Making the audio…' : label}
      </Button>
      {making ? (
        <p role="status" className="mb-0 text-sm text-muted-foreground">
          This takes a few minutes. You can close this window; the audio is kept here when it is
          done.
        </p>
      ) : null}
    </section>
  );
}

function Remove({ status, busy, act }) {
  const [asking, setAsking] = useState(false);
  if (!status.take && !status.live) return null;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={Boolean(busy) || status.run?.status === 'making'}
        onClick={() => setAsking(true)}
      >
        <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
        {busy === 'remove' ? 'Removing…' : 'Remove the audio'}
      </Button>
      <ConfirmModal
        open={asking}
        title="Remove the audio?"
        description={
          status.live
            ? 'The player goes from the article at once and the audio is deleted. Making it again uses credits again.'
            : 'The audio is deleted. Making it again uses credits again.'
        }
        confirmLabel="Remove"
        onConfirm={() => {
          setAsking(false);
          act('remove');
        }}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

export default function ArticleAudioPanel({ contentId }) {
  const { status, error, busy, act, reload } = useArticleAudio(contentId);
  const notice = error ? (
    <p role="alert" className="mb-0 text-sm text-destructive">
      {error}
    </p>
  ) : null;
  if (!status) {
    return error ? (
      <div className="space-y-2">
        {notice}
        <Button type="button" size="sm" variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    ) : (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </p>
    );
  }
  const { take, live } = status;
  return (
    <div className="space-y-4">
      {notice}
      {live ? <Take contentId={contentId} take={live} title="Readers hear this" /> : null}
      {take && take.id !== live?.id ? (
        <Newest contentId={contentId} take={take} busy={busy} act={act} />
      ) : null}
      <Make status={status} error={error} busy={busy} act={act} />
      <Remove status={status} busy={busy} act={act} />
    </div>
  );
}
