/**
 * The Deep review card (ADR 0051): one button that reviews the draft the way
 * an independent technical editor would, and the review it left.
 *
 * The press queues the `deep-review` job (lib/jobs.js runJob) and polls it;
 * the review itself is stored on the draft by the server, so leaving the page
 * loses nothing and the next visit shows the result. The card shows:
 *
 *   - the verdict, and whether it blocks publishing (CHANGES_REQUIRED, a
 *     failed review and a running one all do; the publish gate is on the
 *     server, publish-pipeline.js);
 *   - whether the text has changed since the review, by the same fingerprint
 *     the server stored (deepReviewModel.js contentHashOf);
 *   - every finding with where it is, what to change and its source;
 *   - every claim and how it was checked, and the pages that were read.
 *
 * The button waits for a save: the review reads the stored draft, so a review
 * of unsaved text would answer a question nobody asked.
 *
 * Works against the server that is live today: before the server deploy that
 * adds the job, the press answers with the server's "unknown job type"
 * sentence in the card, and the rest of the page is untouched.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import LinkedSentence from '@/components/admin/shared/LinkedSentence';
import { runJob } from '@/lib/jobs';
import {
  CLAIM_STATUS_INFO,
  CLAUDE_BILLING_URL,
  DEEP_REVIEW_JOB_TYPE,
  SEVERITY_TONE,
  VERDICT_INFO,
  claimsLine,
  contentHashOf,
  findingsLine,
  formatCost,
  isOutOfCredit,
  jobErrorOf,
  reviewStateOf,
} from './deepReviewModel';
import ModelIndicator from '@/components/admin/shared/ModelIndicator';

const when = (iso) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? new Date(t).toLocaleString() : null;
};

function SourceLink({ url }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 break-all underline-offset-2 hover:underline"
    >
      {url}
      <ExternalLink className="h-4 w-4 shrink-0" />
    </a>
  );
}

function Finding({ finding }) {
  return (
    <li className="space-y-1 rounded-md border border-border p-2 text-sm">
      <p className="mb-0 flex flex-wrap items-center gap-2">
        <Badge variant={SEVERITY_TONE[finding.severity] || 'outline'} className="px-2 py-0 text-xs">
          {finding.severity}
        </Badge>
        <span className="font-medium">{finding.area}</span>
        {finding.blocking && (
          <Badge variant="bad" className="px-2 py-0 text-xs">
            blocking
          </Badge>
        )}
        <span className="text-muted-foreground">{finding.location}</span>
      </p>
      <p className="mb-0">{finding.issue}</p>
      {finding.correction && (
        <p className="mb-0 text-muted-foreground">Fix: {finding.correction}</p>
      )}
      {finding.source && (
        <p className="mb-0 text-muted-foreground">
          Source: <SourceLink url={finding.source} />
        </p>
      )}
    </li>
  );
}

function Claims({ claims }) {
  if (!claims.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">Claims ({claims.length})</summary>
      <ul className="mt-2 space-y-2" aria-label="Checked claims">
        {claims.map((claim) => {
          const info = CLAIM_STATUS_INFO[claim.status] || CLAIM_STATUS_INFO.unverified;
          return (
            <li key={claim.id} className="space-y-0.5">
              <p className="mb-0 flex flex-wrap items-center gap-2">
                <Badge variant={info.tone} className="px-2 py-0 text-xs">
                  {info.label}
                </Badge>
                <span>{claim.claim}</span>
              </p>
              <p className="mb-0 text-muted-foreground">
                {claim.location || 'Not found in the draft'}
                {claim.note ? ` · ${claim.note}` : ''}
              </p>
              {claim.source && (
                <p className="mb-0 text-muted-foreground">
                  <SourceLink url={claim.source} />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function Sources({ sources }) {
  if (!sources.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">Pages ({sources.length})</summary>
      <ul className="mt-2 space-y-1" aria-label="Documentation pages">
        {sources.map((source) => (
          <li key={source.url} className="text-muted-foreground">
            {source.read ? 'Read: ' : 'Could not read: '}
            <SourceLink url={source.url} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function Result({ review, stale }) {
  const info = VERDICT_INFO[review.verdict];
  const findings = Array.isArray(review.findings) ? review.findings : [];
  const claims = Array.isArray(review.claims) ? review.claims : [];
  const sources = Array.isArray(review.sources) ? review.sources : [];
  const usage = review.usage || {};
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={info.tone}>{info.label}</Badge>
        <span className="text-sm text-muted-foreground">
          {claimsLine(review.summary)} · {findingsLine(review.summary, findings)}
        </span>
      </div>
      <p className="mb-0 text-sm">{info.help}</p>
      {stale && (
        <p className="mb-0 flex items-start gap-2 text-sm text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          The draft has changed since this review. Run it again to review what is there now.
        </p>
      )}
      {findings.length > 0 && (
        <ul className="space-y-2" aria-label="Review findings">
          {findings.map((finding) => (
            <Finding key={finding.id} finding={finding} />
          ))}
        </ul>
      )}
      <Claims claims={claims} />
      <Sources sources={sources} />
      <p className="mb-0 text-sm text-muted-foreground">
        Reviewed {when(review.finishedAt) || 'earlier'}
        {usage.models?.length ? ` · ${usage.models.join(', ')}` : ''}
        {usage.costUsd !== undefined ? ` · ${formatCost(usage.costUsd)}` : ''}
      </p>
    </div>
  );
}

/** The fingerprint of the text on screen, worked out after render (hashing is async); null until known. */
function useShownHash(text) {
  const [hash, setHash] = useState(null);
  const title = text?.title;
  const subtitle = text?.subtitle;
  const body = text?.body;
  const hasText = Boolean(text);
  useEffect(() => {
    let live = true;
    if (hasText) {
      contentHashOf({ title, subtitle, body }).then((value) => {
        if (live) setHash(value);
      });
    }
    return () => {
      live = false;
    };
  }, [hasText, title, subtitle, body]);
  return hasText ? hash : null;
}

/** The line beside the button. */
function statusText({ progress, state, running, dirty }) {
  if (progress) return progress;
  if (state === 'running' && !running)
    return 'A review is running. It is saved on the draft when it finishes.';
  if (dirty) return 'Save first, so the review reads what you see.';
  return null;
}

/** What the question mark beside the title says. */
function About() {
  return (
    <>
      <p>
        An independent review of this draft. It lists every claim the post makes, checks each one
        against official documentation it searches for and reads, reviews the code, the voice and
        the format against the writing guide, and gives one verdict with every finding located.
      </p>
      <p className="mb-0">
        &ldquo;Changes required&rdquo;, a failed review and a review still running all block
        publishing. Claude does it, and no other provider can take over. It takes a few minutes and
        costs about $1 to $1.50 (at most about $2.60 for a very long draft), web searches included;
        the cost of each run is shown under it.
      </p>
    </>
  );
}

/** What to do when the review stopped because the prepaid credit ran out. */
function OutOfCredit() {
  return (
    <>
      The review stopped because the prepaid AI credit was used up. Reviews run on Claude: add
      credit on{' '}
      <a
        href={CLAUDE_BILLING_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2"
      >
        Claude billing
      </a>
      , then run it again. Until a review finishes, this draft cannot be published.
    </>
  );
}

function FailedNote({ review }) {
  if (isOutOfCredit(review?.error)) {
    return (
      <p className="mb-0 text-sm text-destructive">
        <OutOfCredit />
      </p>
    );
  }
  return (
    <p className="mb-0 text-sm text-destructive">
      The last review did not finish
      <LinkedSentence>{review?.error ? `: ${review.error}` : '.'}</LinkedSentence> A failed review
      blocks publishing; run it again.
    </p>
  );
}

/** Running a review: the job, its progress line and its error. */
function useReviewRun({ contentId, onReviewed }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const start = async () => {
    setRunning(true);
    setError(null);
    setProgress('Queued…');
    try {
      const job = await runJob(
        DEEP_REVIEW_JOB_TYPE,
        { contentId },
        {
          onUpdate: (j) =>
            setProgress(
              j.status === 'running'
                ? 'Reviewing claims, sources, code and voice…'
                : `Job ${j.status}…`
            ),
        }
      );
      setError(jobErrorOf(job));
    } catch (err) {
      setError(err.message);
    } finally {
      setProgress(null);
      setRunning(false);
      await onReviewed?.();
    }
  };
  return { running, progress, error, start };
}

/**
 * @param {object} props
 * @param {string} props.contentId - the draft's id
 * @param {object|null} props.review - the draft's stored `deepReview`
 * @param {{ title?: string, subtitle?: string, body?: string }} [props.text] - the text on screen, to tell a stale review
 * @param {boolean} [props.dirty] - unsaved changes on the page; the button waits for a save
 * @param {() => Promise<void>|void} [props.onReviewed] - called when the job ends, so the page reloads the draft
 */
export default function DeepReviewPanel({ contentId, review, text, dirty = false, onReviewed }) {
  const { running, progress, error, start } = useReviewRun({ contentId, onReviewed });
  const shownHash = useShownHash(text);
  const state = reviewStateOf(review);
  // Stale only when both fingerprints are known and differ; unknown says nothing.
  const stale = Boolean(review?.contentHash && shownHash && shownHash !== review.contentHash);
  const busy = running || state === 'running';

  return (
    <Card>
      <CardHeading icon={ShieldCheck} title="Deep review" titleClassName="text-base">
        <About />
      </CardHeading>
      <CardContent className="space-y-3">
        {error && !(isOutOfCredit(error) && isOutOfCredit(review?.error)) && (
          <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {isOutOfCredit(error) ? <OutOfCredit /> : <LinkedSentence>{error}</LinkedSentence>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={start} disabled={busy || dirty || !contentId}>
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="mr-2 h-4 w-4" />
            )}
            {state === 'none' ? 'Run Deep review' : 'Run again'}
          </Button>
          <span className="text-sm text-muted-foreground">
            {statusText({ progress, state, running, dirty })}
          </span>
        </div>
        {/* One press runs two tasks: the review itself, then the check of its sources. */}
        <ModelIndicator task="deepReview" />
        <ModelIndicator task="deepReviewSources" />
        {state === 'failed' && !busy && <FailedNote review={review} />}
        {state === 'complete' && <Result review={review} stale={stale} />}
      </CardContent>
    </Card>
  );
}
