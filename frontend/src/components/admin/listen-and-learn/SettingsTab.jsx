/**
 * Settings — the things set once, not per run (ADR 0033 §4).
 *
 * The voice model is the Listen & Learn speech task's, chosen under AI
 * Engine → Tasks (ADR 0034 slice 5, #860), so this tab links there rather
 * than offering a second place to change the same choice — two editors over
 * one setting is how they drift. What belongs here is what the server says
 * about speech today: which model the task resolves to and what it costs,
 * which voices a book may pick, which providers are configured and which
 * would run, and the fallback rules — read from
 * `GET cms/listen-and-learn/speech-options`, never described from memory.
 *
 * What a card is, is behind the question mark beside its heading (#1951).
 * What stays on the card is what the server says today (the model and its
 * cost, the voices, the provider order and each provider's state) and the
 * one warning: audio files can be fetched by anyone who has their address.
 * The card that only explained grounding is gone from here: its two facts
 * are in the question marks of the two cards on the Generate tab, beside the
 * runs they describe.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { tabHref } from '@/components/admin/ai-engine/tabs';
import { useVoiceList } from '@/components/admin/platform-settings/PodcastVoices';
import { voicesOf } from '@/components/admin/platform-settings/VoiceSelect';
import {
  AUDIO_SETTINGS_HREF,
  formatCost,
  formatCredits,
  hasLearningVoices,
  providerName,
} from './episodeView';

/** One line per provider: its state in the shared vocabulary, and why. */
function providerState(provider) {
  if (!provider.allowed) {
    return { system: 'unknown', note: `not for Listen & Learn — ${provider.reason}` };
  }
  if (provider.configured) return { system: 'healthy', note: 'configured' };
  return { system: 'critical', note: `not configured — needs ${provider.requirement}` };
}

export function ProviderRow({ provider, wouldRun }) {
  const { system, note } = providerState(provider);
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <code className="text-foreground">{provider.id}</code>
      <StatusBadge system={system} size="xs" />
      {provider.id === wouldRun && (
        <Badge variant="outline" className="text-xs">
          runs today
        </Badge>
      )}
      <span className="text-xs text-muted-foreground">{note}</span>
    </li>
  );
}

/**
 * Which model the Listen & Learn speech task resolves to, why, and what it
 * costs — the server's answer (`model` on the speech options), never a
 * list kept here.
 */
function TaskModelLine({ catalog }) {
  if (catalog?.error) return <>Speech options could not be read: {catalog.error}</>;
  if (!catalog) return <>Loading the speech options…</>;
  const { model } = catalog;
  if (!model) return <>The voice model is the Listen &amp; Learn speech task&apos;s.</>;
  if (model.error) return <>No voice model is eligible right now: {model.error}</>;
  const credits = formatCredits(model.perEpisodeCredits);
  const price =
    typeof model.perEpisodeUsd === 'number'
      ? `, at up to ${formatCost(model.perEpisodeUsd)}${credits ? ` (${credits})` : ''} an episode`
      : '';
  return (
    <>
      Episodes are read with <code className="text-foreground">{model.model}</code>
      {model.provider ? ` via ${providerName(model.provider)}` : ''}
      {price}
      {model.why ? ` — ${model.why}` : ''}.
    </>
  );
}

const SPEAKERS = ['Maya', 'Elena', 'Narrator'];

/** Whose choice the voices are, as a sentence. */
const VOICE_SOURCE = Object.freeze({
  learning: 'Episodes are read in the voices chosen for Learning.',
  podcast: 'No voices are chosen for Learning, so episodes are read in the podcast voices.',
});

/** The voices in use, by name where the ElevenLabs listing can be read. */
function VoicesInUse({ report }) {
  const { list } = useVoiceList(Boolean(report.source));
  if (report.error) {
    return (
      <p role="alert" className="last:mb-0 text-destructive">
        {report.error}
      </p>
    );
  }
  if (!report.source) {
    return (
      <p className="last:mb-0 text-warn">
        No voices are chosen for Learning or for the podcast, so a run is refused before it spends
        anything.
      </p>
    );
  }
  const names = new Map(voicesOf(list).map((voice) => [voice.voiceId, voice.name]));
  return (
    <>
      <p className="last:mb-0">{VOICE_SOURCE[report.source] || VOICE_SOURCE.learning}</p>
      <ul className="flex flex-wrap gap-1.5" aria-label="Voices in use">
        {SPEAKERS.filter((name) => report.voices[name]).map((name) => (
          <li key={name}>
            <Badge variant="outline" className="text-xs">
              {name}: {names.get(report.voices[name]) || report.voices[name]}
            </Badge>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Which voices read an episode today, and where to change them. */
function VoicesCard({ catalog }) {
  const known = hasLearningVoices(catalog);
  return (
    <Card>
      <CardHeading title="Voices" titleClassName="text-base">
        The voices for Learning are chosen once, under Settings, Audio. A book can name voices of
        its own instead (Library, Edit book, Voices): one for each host of a dialogue and one
        narrator for a chapter read from text.
      </CardHeading>
      <CardContent className="space-y-3 text-sm">
        {known ? <VoicesInUse report={catalog.learningVoices} /> : null}
        {catalog && !catalog.error && !known ? (
          <p className="last:mb-0 text-muted-foreground">
            The voices in use are shown here once the server update is in.
          </p>
        ) : null}
        <p className="last:mb-0">
          Change them under{' '}
          <Link to={AUDIO_SETTINGS_HREF} className="text-primary underline underline-offset-4">
            Settings → Audio
          </Link>
          .
        </p>
      </CardContent>
    </Card>
  );
}

export default function SettingsTab({ hub }) {
  const { catalog } = hub;
  const [advanced, setAdvanced] = useState(false);
  const speech = catalog?.speech;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Voice and cost" titleClassName="text-base">
          Listen &amp; Learn is read by ElevenLabs, from the same monthly credits as the podcast.
          There is no second provider: when the credits run out, a run stops and keeps the lessons
          it has finished. On the AI Engine&apos;s Tasks tab the model is on the Listen &amp; Learn
          speech row.
        </CardHeading>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground" data-testid="task-model-line">
            <TaskModelLine catalog={catalog} />
          </p>
          <p className="last:mb-0">
            The model is chosen under{' '}
            <Link to={tabHref('routing')} className="text-primary underline underline-offset-4">
              AI Engine → Tasks
            </Link>
            .
          </p>
        </CardContent>
      </Card>

      <VoicesCard catalog={catalog} />

      <Card>
        <CardHeading title="Where audio lives" titleClassName="text-base">
          Every take is a file of its own, stamped with the time it was made. So regenerating never
          overwrites the take before it, and a browser that saved an old take cannot play it in
          place of the new one. Older files with no stamp are kept by a browser for five minutes at
          most.
        </CardHeading>
        {/* A warning, so it stays on the card: it is about what the owner
            puts in a chapter, before anything is approved. */}
        <CardContent className="text-sm text-muted-foreground">
          <p className="last:mb-0">
            Audio files are served anonymously by path, drafts included: the review gate is on the
            chapter document, which is what the site lists, not on the bytes. Do not read anything
            into a chapter you would not want reachable by someone who guesses its address.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          about="Providers and fallback"
          titleClassName="text-base"
          title={
            <button
              type="button"
              onClick={() => setAdvanced((v) => !v)}
              aria-expanded={advanced}
              aria-controls="speech-advanced"
              className="flex items-center gap-2"
            >
              {advanced ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
              Providers and fallback
            </button>
          }
        >
          Which speech providers are set up, which one would run today, and the order they are tried
          in. A pin that names a provider that is not set up makes a run fail; it does not move on
          to the next one.
        </CardHeading>
        {advanced && (
          <CardContent id="speech-advanced" className="space-y-3 text-sm text-muted-foreground">
            {speech ? (
              <>
                <p>
                  Order for Listen &amp; Learn: <code>{speech.order.join(' → ')}</code>. The first
                  configured one runs unless <code>{speech.pin.setting}</code> pins one
                  {speech.pin.value ? (
                    <>
                      {' '}
                      (pinned to <code>{speech.pin.value}</code>)
                    </>
                  ) : (
                    ' (not pinned)'
                  )}
                  .
                </p>
                {speech.pin.ignored && (
                  <p>
                    That setting still holds an older value, <code>{speech.pin.ignored}</code>. It
                    is not used any more and can be removed.
                  </p>
                )}
                {speech.pinError && (
                  <p role="alert" className="text-destructive">
                    {speech.pinError}
                  </p>
                )}
                <ul className="space-y-1.5">
                  {speech.providers.map((provider) => (
                    <ProviderRow key={provider.id} provider={provider} wouldRun={speech.wouldRun} />
                  ))}
                </ul>
                {!speech.wouldRun && !speech.pinError && (
                  <p className="last:mb-0">
                    No provider is configured: runs save transcripts with no audio until a key
                    lands.
                  </p>
                )}
              </>
            ) : (
              <p className="last:mb-0">
                {catalog?.error ? `Could not read the providers: ${catalog.error}` : 'Loading…'}
              </p>
            )}
          </CardContent>
        )}
      </Card>
    </div>
  );
}
