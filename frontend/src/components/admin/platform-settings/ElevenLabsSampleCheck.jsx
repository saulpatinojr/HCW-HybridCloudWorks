/**
 * The live check of the ElevenLabs card: a short sample read aloud, in the
 * podcast voices or in the ones Learning uses, and the question asked before
 * it spends credits. The card's own header says why it is built this way.
 */
import React, { useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { learningVoicesSaved } from './LearningVoices';
import { PODCAST_HOSTS } from './PodcastVoices';
import { count } from './useElevenLabs';

/** "about 257 credits", or "credits" before the sample's size is known. */
const aboutCredits = (characters) =>
  typeof characters === 'number' ? `about ${count(characters)} credits` : 'credits';

/** Refusals whose fix is in the Podcast voices section above, not a retry. */
const VOICE_FIXES = Object.freeze({
  paid_plan_required:
    'Choose voices your plan allows under Podcast voices above (the ones listed as usable), Save, and run the check again.',
  voices_not_chosen:
    'Choose a voice for each host under Podcast voices above, Save, and run the check again.',
  invalid_voice:
    'Choose the voices again under Podcast voices above, Save, and run the check again.',
});

/** What to do about a refused sample, naming the picker that was used. */
const fixFor = ({ code, product }) => {
  const fix = VOICE_FIXES[code];
  return product === 'listenAndLearn'
    ? fix?.replace('Podcast voices above', 'Learning voices above')
    : fix;
};

function SampleResult({ sample }) {
  if (!sample) return null;
  if (sample.error) {
    const fix = fixFor(sample);
    return (
      <div className="space-y-1">
        <p className="text-sm text-destructive">{sample.error}</p>
        {fix ? <p className="text-sm font-medium">{fix}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-1">
      {sample.audioUrl ? (
        <p className="text-sm text-muted-foreground">
          Kept as the Last sample above, to replay for nothing.
        </p>
      ) : (
        <p className="text-sm text-warn">{sample.audioError ?? 'No audio was returned.'}</p>
      )}
      <p className="text-sm">
        {`Characters billed: ${count(sample.charactersBilled)}`}
        {sample.billedEstimated ? ' (our count)' : ''}
      </p>
      <p className="text-sm">
        {`Credits left: ${count(sample.creditsLeft)} of ${count(sample.creditLimit)}`}
      </p>
    </div>
  );
}

/** The two samples the check can read; the first is the one every server knows. */
const SAMPLE_LABELS = Object.freeze({
  podcast: 'Render a new sample',
  listenAndLearn: 'Render a Learning sample',
});

function SampleButton({ product, characters, disabled, running, onRun }) {
  const label = SAMPLE_LABELS[product];
  const Icon = running ? Loader2 : Play;
  return (
    <Button
      type="button"
      size="sm"
      variant={product === 'podcast' ? 'default' : 'outline'}
      onClick={() => onRun(product)}
      disabled={disabled || running}
    >
      <Icon className={`mr-2 h-4 w-4 ${running ? 'animate-spin' : ''}`} aria-hidden="true" />
      {typeof characters === 'number' ? `${label} (${aboutCredits(characters)})` : label}
    </Button>
  );
}

function LiveCheck({ characters, configured, voicesChosen, learning, running, onRun, sample }) {
  return (
    <div className="space-y-2 rounded-xl border border-border p-4 md:p-6">
      <SectionHeading as="h4" className="font-medium" title="Live check">
        Renders a fixed two-turn sample of {count(characters)} characters through the real provider,
        about {count(characters)} credits, in the saved podcast voices or the ones Learning uses. It
        proves the key, both voices and the credit check without spending a month on an episode. It
        asks before it spends.
      </SectionHeading>
      {configured && !voicesChosen ? (
        <p className="text-sm text-warn">
          Choose the podcast voices first: save a voice for each host above.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SampleButton
          product="podcast"
          characters={characters}
          disabled={!configured || !voicesChosen}
          running={running}
          onRun={onRun}
        />
        {learning.known ? (
          <SampleButton
            product="listenAndLearn"
            characters={characters}
            disabled={!configured || !learning.chosen}
            running={running}
            onRun={onRun}
          />
        ) : null}
      </div>
      <SampleResult sample={sample} />
    </div>
  );
}

/** Whether the saved pair is the pair the last sample used. */
function sameVoices(saved, lastSample) {
  const voices = lastSample?.voices;
  if (!saved || !voices) return false;
  return PODCAST_HOSTS.every(
    (host) => Boolean(saved[host]) && voices[host]?.voiceId === saved[host]
  );
}

/** What a render spends, of what is left, and that the last sample replays free. */
function confirmDescription({ characters, creditsLeft, lastSample }) {
  const spend =
    typeof creditsLeft === 'number'
      ? `This spends ${aboutCredits(characters)} of the ${count(creditsLeft)} left.`
      : `This spends ${aboutCredits(characters)}; the credits left could not be read.`;
  return lastSample
    ? `${spend} The last sample can be replayed free under Last sample.`
    : `${spend} There is no sample to replay yet.`;
}

/**
 * The one step between the button and the spend, in the admin pages'
 * ConfirmModal. It asks; it never blocks.
 */
function RenderConfirm({
  open,
  characters,
  creditsLeft,
  lastSample,
  sameAsLast,
  onConfirm,
  onCancel,
}) {
  return (
    <ConfirmModal
      open={open}
      title="Render a new sample?"
      description={confirmDescription({ characters, creditsLeft, lastSample })}
      preview={
        sameAsLast ? (
          <p className="text-sm font-medium text-warn">
            The last sample already used these voices.
          </p>
        ) : null
      }
      confirmLabel={`Render (${aboutCredits(characters)})`}
      destructive={false}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/** Whether a valid pair is saved: what the live check and every episode read. */
export function savedVoicesChosen(setting) {
  if (setting.loading || setting.error) return false;
  if (!setting.meta.exists || setting.meta.stored !== 'valid') return false;
  return PODCAST_HOSTS.every((host) => Boolean(setting.value?.[host]));
}

/** The live check and the question it asks before it spends, for either product. */
export default function SampleCheck({ eleven, configured, podcast, learning, lastSample }) {
  // The product whose sample is being asked about, or null.
  const [asking, setAsking] = useState(null);
  const podcastChosen = savedVoicesChosen(podcast);
  const learningChosen = learningVoicesSaved(learning);
  const characters = eleven.status?.sample?.characters;
  // Learning with nothing of its own is read in the podcast voices.
  const heardIn = asking === 'listenAndLearn' && learningChosen ? learning.saved : podcast.saved;
  return (
    <>
      <LiveCheck
        characters={characters}
        configured={configured}
        voicesChosen={podcastChosen}
        learning={{
          known: !learning.loading && !learning.error,
          chosen: learningChosen || podcastChosen,
        }}
        running={eleven.running}
        onRun={setAsking}
        sample={eleven.sample}
      />
      <RenderConfirm
        open={asking !== null}
        characters={characters}
        creditsLeft={eleven.status?.subscription?.creditsLeft}
        lastSample={lastSample}
        sameAsLast={sameVoices(heardIn, lastSample)}
        onConfirm={() => {
          setAsking(null);
          eleven.runSample(asking);
        }}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
