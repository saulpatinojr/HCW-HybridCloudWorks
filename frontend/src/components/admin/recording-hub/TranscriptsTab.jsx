/**
 * Transcripts — review and approval (#576).
 *
 * The podcast pipeline's output from published articles (#435) and from
 * recordings (#434), each row carrying where it came from and what the Podbean
 * host has done with it. Approving one here is what queues that publish, which
 * is why the list is the hub's, not this tab's: Distribution shows the other
 * side of the same record.
 *
 * Opening a transcript replaces the list with its detail view, as it did on
 * the Podcast tab — the source sits beside the transcript there, with the
 * attribution warning.
 */
import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle,
  Download,
  FileText,
  Loader2,
  Mic,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { safeUrl } from '@/lib/safeUrl';
import { LINK_PARAMS } from '@/lib/itemLinks';
import useLinkedItem from '@/hooks/useLinkedItem';
import RoleGate from '@/components/admin/RoleGate';
import { fmtDate } from './recordingView';
import { HostLine, ReadState, SourceChip, StatusBadge } from './shared';

/** One transcript as its own row, so the Decision Center's link can ring it and its review action can follow its status. */
export function TranscriptRow({ item, onOpen, onReview, onRetry, busy }) {
  const audio = safeUrl(item.audioUrl);
  // `?transcript=<id>` (the dashboard's Decision Center) scrolls to this row and rings it.
  const { ref, linkedProps, linkedClassName } = useLinkedItem(LINK_PARAMS.transcript, item.id);
  return (
    <Card ref={ref} {...linkedProps} className={linkedClassName}>
      <CardContent className="p-4 space-y-2">
        {/* `flex-wrap`, and the buttons a full line below 1024px wide, so they
            go under the title on a phone instead of off its edge (#1951). */}
        <div className="flex flex-wrap items-start gap-3">
          <div className="rounded-full bg-muted p-2 mt-0.5 shrink-0">
            <Mic className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <p className="font-semibold text-sm truncate" title={item.title || item.id}>
              {item.title || item.id}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <SourceChip item={item} />
              <StatusBadge status={item.status} />
              {item.truncated && <Badge variant="warn">truncated</Badge>}
              {item.audioError && (
                <Badge variant="bad" title={item.audioError}>
                  audio failed
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">{fmtDate(item.generatedAt)}</span>
            </div>
            {item.audioError && <p className="text-xs text-bad">{item.audioError}</p>}
            {item.error && item.status === 'failed' && (
              <p className="text-xs text-bad">{item.error}</p>
            )}
            <HostLine item={item} onRetry={onRetry} retrying={busy === `retry:${item.id}`} />
          </div>
          <div className="flex w-full flex-wrap gap-1.5 lg:w-auto lg:shrink-0">
            {audio && (
              <Button size="sm" variant="outline" className="h-7 text-xs px-2" asChild>
                <a href={audio} download={`${item.id}.mp3`}>
                  <Download className="h-3 w-3 mr-1" /> Download MP3
                </a>
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs px-2"
              onClick={() => onOpen(item.id)}
            >
              <FileText className="h-3 w-3 mr-1" /> Review
            </Button>
            {/* The review route is publisher either way (lib/podcast/handlers.js
                reviewTranscript): approving queues the host publish and
                returning to draft withdraws it. A failed transcript has no
                review button, so it gets no gate and no sentence beside
                nothing; the sentence names the button that is there. */}
            {item.status !== 'failed' && (
              <RoleGate
                minRole="publisher"
                reason={
                  item.status === 'published'
                    ? 'Returning a transcript to draft needs the publisher role.'
                    : 'Approving a transcript for the host needs the publisher role.'
                }
              >
                {item.status === 'published' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs px-2"
                    onClick={() => onReview(item, 'draft')}
                    disabled={busy === `review:${item.id}`}
                  >
                    <Undo2 className="h-3 w-3 mr-1" /> Return to draft
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="h-7 text-xs px-2"
                    onClick={() => onReview(item, 'published')}
                    disabled={busy === `review:${item.id}`}
                  >
                    <CheckCircle className="h-3 w-3 mr-1" /> Approve
                  </Button>
                )}
              </RoleGate>
            )}
          </div>
        </div>
        {audio && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <audio
            controls
            preload="none"
            src={audio}
            className="w-full h-8"
            aria-label={`Audio: ${item.title || item.id}`}
          />
        )}
      </CardContent>
    </Card>
  );
}

/** The review view: the dialogue beside its source. */

export function TranscriptDetail({ item, onBack }) {
  const isArticle = item.sourceKind === 'article';
  const leaks = Array.isArray(item.attributionLeaks) ? item.attributionLeaks : [];
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onBack}>
        <ArrowLeft className="h-3 w-3 mr-1" /> Back to transcripts
      </Button>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardContent className="p-4 space-y-3">
            <div>
              <h3 className="font-semibold text-base">{item.title}</h3>
              {item.summary && <p className="text-sm text-muted-foreground">{item.summary}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={item.status} />
              {item.truncated && <Badge variant="warn">truncated</Badge>}
              <span className="text-xs text-muted-foreground">{fmtDate(item.generatedAt)}</span>
            </div>
            {safeUrl(item.audioUrl) && (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <audio
                controls
                preload="metadata"
                src={safeUrl(item.audioUrl)}
                className="w-full h-8"
              />
            )}
            {item.audioError && <p className="text-xs text-bad">Audio: {item.audioError}</p>}
            <ol className="space-y-2 text-sm" aria-label="Transcript">
              {(item.transcript || []).map((turn, i) => (
                <li key={i} className="grid grid-cols-[6rem_1fr] gap-2">
                  <span className="font-semibold text-foreground">{turn.speaker}</span>
                  <span>{turn.text}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-3 text-sm">
            <h4 className="font-semibold">Source</h4>
            <SourceChip item={item} />
            {isArticle ? (
              <>
                <p>
                  <span className="text-muted-foreground">Title:</span> {item.sourceTitle || '—'}
                </p>
                <p>
                  <span className="text-muted-foreground">Slug:</span>{' '}
                  <code className="text-xs">{item.sourceSlug || '—'}</code>
                </p>
                {Array.isArray(item.keyTakeaways) && item.keyTakeaways.length > 0 && (
                  <div>
                    <p className="text-muted-foreground">Key takeaways</p>
                    <ul className="list-disc pl-5 space-y-1">
                      {item.keyTakeaways.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <>
                <p>
                  <span className="text-muted-foreground">Recording id:</span>{' '}
                  <code className="text-xs">{item.sourceId || '—'}</code>
                </p>
                <p>
                  <span className="text-muted-foreground">Title:</span> {item.sourceTitle || '—'}
                </p>
                {item.source?.durationMs > 0 && (
                  <p>
                    <span className="text-muted-foreground">Duration:</span>{' '}
                    {Math.round(item.source.durationMs / 60000)} min
                    {Number.isFinite(item.source.segmentsIncluded) &&
                    Number.isFinite(item.source.segmentCount)
                      ? ` · ${item.source.segmentsIncluded}/${item.source.segmentCount} segments used`
                      : ''}
                  </p>
                )}
                {leaks.length > 0 ? (
                  <div
                    role="alert"
                    className="p-2 rounded border border-warn-border bg-warn-soft text-warn text-xs space-y-1"
                  >
                    <p className="font-semibold flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" /> Attribution check
                    </p>
                    <p>
                      The dialogue repeats {leaks.length} speaker label
                      {leaks.length === 1 ? '' : 's'} from the transcript verbatim. The episode is a
                      retelling and must not name or quote anyone who was in the room; fix the lines
                      before approving.
                    </p>
                    <ul className="list-disc pl-5">
                      {leaks.map((l, i) => (
                        <li key={i}>
                          <code>{typeof l === 'string' ? l : JSON.stringify(l)}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-ok">
                    Attribution check: no transcript speaker label appears in the dialogue.
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function TranscriptsTab({ hub }) {
  const {
    items,
    loading,
    loadError,
    detail,
    busyKey,
    reload,
    open,
    closeDetail,
    review,
    retryHost,
  } = hub;

  if (detail) return <TranscriptDetail item={detail} onBack={closeDetail} />;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold text-sm">Transcripts</h3>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          onClick={reload}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
        </Button>
      </div>
      <ReadState
        loading={loading}
        loadError={loadError}
        empty={items.length === 0}
        emptyMessage="No transcripts yet. Generate one from a live article on the Publish page, or from a recording on the Recordings tab."
      />
      <div className="space-y-2">
        {items.map((item) => (
          <TranscriptRow
            key={item.id}
            item={item}
            onOpen={open}
            onReview={review}
            onRetry={retryHost}
            busy={busyKey}
          />
        ))}
      </div>
    </div>
  );
}
