/**
 * The ElevenLabs voices on the Audio tab, for the podcast and (ADR 0055) for
 * Listen & Learn: ElevenLabs's plan and credits, what the
 * last render billed, and the owner's live check (#432; ADR 0029 §2a, amended
 * 2026-09-26).
 *
 *   GET  cms/podcast/elevenlabs          plan, credits used / limit, reset
 *                                        date, the last render's billed
 *                                        characters, the last sample to
 *                                        replay; "not configured" is a 200,
 *                                        not an error
 *   POST cms/podcast/elevenlabs/sample   a fixed two-turn sample of under 300
 *                                        characters through the real provider,
 *                                        in the saved podcast voices
 *
 * Between the two, the Podcast voices picker (PodcastVoices.jsx, #725): the
 * owner plays the voices the key may use and saves one per host. The code has
 * no default voice, so the live check waits for a saved pair, and a 402
 * `paid_plan_required` says to choose voices the plan allows.
 *
 * Below it, the Learning voices picker (LearningVoices.jsx), and a second
 * button on the live check that reads the same sample in those voices. That
 * button is offered only once the server has answered for the Learning
 * setting: an older one ignores `?product=` and would bill a podcast sample.
 *
 * The server does the work (functions/src/lib/podcast/elevenlabs-admin.js).
 * This card reads it, and runs the check on a click, never on load, because
 * the check spends credits.
 *
 * ## Replay first, spend on purpose (owner request 2026-09-27)
 *
 * Two checks were spent only to test playback, because the player showed
 * only for a check run in the same session. Now the status read carries
 * `lastSample`, the last stored sample, and the **Last sample** section plays
 * it from the media route on every load: replaying costs nothing and never
 * reaches ElevenLabs. **Render a new sample** asks first, in the admin
 * ConfirmModal, naming the credits left, that the last sample replays free,
 * and whether it already used the saved voices. It confirms; it does not
 * block.
 */

import React, { useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import IntegrationBadge from '@/components/admin/shared/IntegrationBadge';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, Loader2, Mic, RefreshCw } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { safeUrl } from '@/lib/safeUrl';
import { relativeTime, useSetting } from './settingShared';
import {
  ELEVENLABS_SAMPLE_ROUTE,
  ELEVENLABS_STATUS_ROUTE,
  count,
  useElevenLabs,
} from './useElevenLabs';
import SampleCheck, { savedVoicesChosen } from './ElevenLabsSampleCheck';
import ArticleVoice from './ArticleVoice';
import LearningVoices from './LearningVoices';
import PodcastVoices, { PODCAST_HOSTS, useVoiceList } from './PodcastVoices';

// The routes, the figure format and the card's reads live in useElevenLabs.js;
// they are exported from here too, where other code has imported them.
export { ELEVENLABS_SAMPLE_ROUTE, ELEVENLABS_STATUS_ROUTE, useElevenLabs };

const day = (iso) =>
  typeof iso === 'string' && iso.length >= 10 ? `${iso.slice(0, 10)} (UTC)` : 'not reported';

/**
 * What wrote the last ElevenLabs usage row, as a person reads it. An
 * episode row written since ADR 0034 slice 5 (#860) carries the task as
 * `source` (ai:podcastVoice) and this slug as `product`; one written before
 * carries only `source: podcast:audio`. So the key is `product` first,
 * `source` as the historical fallback (`renderSourceOf`).
 */
const RENDER_SOURCES = Object.freeze({
  'podcast:audio': 'an episode',
  'podcast:sample': 'a live check',
  'listen-and-learn:audio': 'a Learning episode',
  'article:audio': 'an article',
  'intro-music': 'intro music',
});

/** The sentence for a last-render row, by its product, else its source; undefined for neither. */
export const renderSourceOf = (lastRender) =>
  RENDER_SOURCES[lastRender?.product] ?? RENDER_SOURCES[lastRender?.source];

function PlanFigures({ subscription }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Plan</dt>
      <dd>
        {subscription.tier ?? 'not reported'}
        {subscription.status ? ` (${subscription.status})` : ''}
      </dd>
      <dt className="text-muted-foreground">Credits</dt>
      <dd>
        {`${count(subscription.creditsUsed)} used of ${count(subscription.creditLimit)}, ${count(subscription.creditsLeft)} left`}
      </dd>
      <dt className="text-muted-foreground">Resets</dt>
      <dd>{day(subscription.resetAt)}</dd>
    </dl>
  );
}

function FreePlanNote() {
  return (
    <p className="flex items-start gap-2 rounded-md border border-warn-border bg-warn-soft px-3 py-2 text-xs">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
      <span>
        Free plan: no commercial licence. Episodes voiced on it are for testing and are never
        published to Podbean; approval refuses them, and Learning episodes the same way. Upgrade,
        then regenerate, to publish.
      </span>
    </p>
  );
}

function LastRender({ lastRender, lastRenderError }) {
  if (lastRenderError) {
    return <p className="text-xs text-warn">Last render: {lastRenderError}</p>;
  }
  if (!lastRender) {
    return <p className="text-xs text-muted-foreground">No ElevenLabs render recorded yet.</p>;
  }
  const from = renderSourceOf(lastRender);
  const when = relativeTime(lastRender.at);
  return (
    <p className="text-sm">
      {`Last render billed ${count(lastRender.characters)} characters`}
      {lastRender.estimated ? ' (our count; ElevenLabs sent no figure)' : ''}
      {from ? `, ${from}` : ''}
      {when ? `, ${when}` : ''}
    </p>
  );
}

/** "Rendered 2026-09-27 14:03 (UTC), 257 characters billed then." */
function sampleFacts(lastSample) {
  const at = lastSample.renderedAt;
  const when =
    typeof at === 'string' && at.length >= 16
      ? `Rendered ${at.slice(0, 10)} ${at.slice(11, 16)} (UTC)`
      : 'Render time not recorded';
  const billed =
    typeof lastSample.charactersBilled === 'number'
      ? `, ${count(lastSample.charactersBilled)} characters billed then`
      : '';
  return `${when}${billed}.`;
}

/** "Voices: Maya: Bella, Elena: Jessica.", each named by the record, else the list, else its id. */
function sampleVoices(voices, names) {
  if (!voices) return 'Voices: not recorded.';
  const named = PODCAST_HOSTS.map((host) => {
    const voice = voices[host];
    return `${host}: ${voice?.name || names.get(voice?.voiceId) || voice?.voiceId || 'not recorded'}`;
  });
  return `Voices: ${named.join(', ')}.`;
}

/**
 * The last stored sample, playable from the media route on every load.
 * Replaying it reaches our own storage only, never ElevenLabs.
 */
function LastSample({ lastSample, lastSampleError, names, configured }) {
  if (!lastSample && lastSampleError) {
    return <p className="text-xs text-warn">Last sample: {lastSampleError}</p>;
  }
  if (!lastSample) {
    return configured ? (
      <p className="text-xs text-muted-foreground">
        No sample yet. The next render is kept here, and replaying it costs nothing.
      </p>
    ) : null;
  }
  const src = safeUrl(resolveMediaUrl(lastSample.audioUrl));
  return (
    <section
      aria-labelledby="elevenlabs-last-sample"
      className="space-y-2 rounded-xl border border-border p-4"
    >
      <p id="elevenlabs-last-sample" className="text-sm font-medium">
        Last sample
      </p>
      {src ? (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio controls preload="metadata" src={src} className="h-8 w-full" />
      ) : null}
      <p className="text-xs text-muted-foreground">
        {sampleFacts(lastSample)}
        {lastSample.product === 'listenAndLearn' ? ' Read as Learning is read.' : ''}
      </p>
      <p className="text-xs text-muted-foreground">{sampleVoices(lastSample.voices, names)}</p>
      <p className="text-xs font-medium">Replaying costs nothing.</p>
    </section>
  );
}

function StatusBody({ status }) {
  if (!status?.configured) {
    return (
      <div className="space-y-1">
        <Badge variant="outline">Not configured</Badge>
        <p className="text-xs text-muted-foreground">
          {status?.reason ?? 'ELEVENLABS_API_KEY is not configured.'}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {status.subscription ? <PlanFigures subscription={status.subscription} /> : null}
      {status.subscription?.freePlan ? <FreePlanNote /> : null}
      {status.subscriptionError ? (
        <p className="text-xs text-warn">{status.subscriptionError}</p>
      ) : null}
      <LastRender lastRender={status.lastRender} lastRenderError={status.lastRenderError} />
    </div>
  );
}

/** Voice names by id, from the one listing the picker also shows. */
function useVoiceNames(list) {
  return useMemo(
    () =>
      new Map(
        (Array.isArray(list?.voices) ? list.voices : []).map((voice) => [voice.voiceId, voice.name])
      ),
    [list]
  );
}

/** The account: loading, unreadable with a retry, or its plan and last render. */
function AccountState({ eleven }) {
  if (eleven.loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the ElevenLabs account…
      </p>
    );
  }
  if (eleven.error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
      >
        <span>ElevenLabs: {eleven.error}</span>
        <Button type="button" size="sm" variant="outline" onClick={eleven.reload}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" /> Retry
        </Button>
      </div>
    );
  }
  return <StatusBody status={eleven.status} />;
}

export default function ElevenLabsCard({ authReady }) {
  const eleven = useElevenLabs(authReady);
  const voices = useSetting('podcast-voices', authReady);
  const learning = useSetting('learning-voices', authReady);
  const article = useSetting('article-voice', authReady);
  const { status, loading, error } = eleven;
  const configured = status?.configured === true;
  const voiceList = useVoiceList(configured);
  const names = useVoiceNames(voiceList.list);
  // A render in this session is newer than what the status read last said.
  const fresh = eleven.sample?.lastSample ?? null;
  const lastSample = fresh ?? status?.lastSample ?? null;

  return (
    <Card>
      <CardHeading
        icon={Mic}
        title="ElevenLabs voices"
        badge={<IntegrationBadge id="elevenlabs" />}
      >
        ElevenLabs reads the podcast, Listen &amp; Learn and articles from one monthly allowance of
        credits. Before a render sends anything it checks the credits left, and refuses a job they
        cannot cover in full.
      </CardHeading>
      <CardContent className="space-y-4 pt-0">
        <AccountState eleven={eleven} />
        <PodcastVoices setting={voices} configured={configured} voiceList={voiceList} />
        <LearningVoices
          setting={learning}
          podcastVoices={savedVoicesChosen(voices) ? voices.saved : null}
          voiceList={voiceList}
        />
        <ArticleVoice setting={article} voiceList={voiceList} />
        {fresh || (!loading && !error) ? (
          <LastSample
            lastSample={lastSample}
            lastSampleError={status?.lastSampleError}
            names={names}
            configured={configured}
          />
        ) : null}
        <SampleCheck
          eleven={eleven}
          configured={configured}
          podcast={voices}
          learning={learning}
          lastSample={lastSample}
        />
      </CardContent>
    </Card>
  );
}
