/**
 * Learning voices: the ElevenLabs voices Listen & Learn is read in (ADR 0055).
 *
 *   GET/PUT cms/platform-settings/learning-voices   { Maya, Elena, Narrator? }
 *
 * Nothing chosen here means Learning is read in the podcast voices, so this
 * section may stay empty. The two hosts must differ, as on the podcast. The
 * narrator, who reads a chapter alone, is optional.
 *
 * The website can be live before the server that knows this setting. That
 * server answers 404, and the section then says what is missing and offers
 * no form.
 */
import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { PODCAST_HOSTS } from './PodcastVoices';
import { SaveRow, StoredState } from './settingShared';
import { usePreviewPlayer } from './VoicePreview';
import VoiceSelect, { voicesOf } from './VoiceSelect';

const NARRATOR = 'Narrator';

/** The server that is live has no such setting yet. */
export const isMissingSetting = (setting) =>
  setting.errorStatus === 404 || setting.errorStatus === 400;

const hasBothHosts = (voices) => PODCAST_HOSTS.every((host) => Boolean(voices?.[host]));

/** Whether the setting was read and both hosts are stored in it. */
export const learningVoicesSaved = (setting) =>
  !setting.loading && !setting.error && hasBothHosts(setting.saved);

/** What nothing chosen means, in one line. */
function NothingChosen({ podcastVoices }) {
  return hasBothHosts(podcastVoices) ? (
    <p className="last:mb-0 text-xs text-muted-foreground">
      Nothing chosen here, so Learning is read in the podcast voices.
    </p>
  ) : (
    <p className="last:mb-0 text-xs text-warn">
      Nothing chosen here and no podcast voices saved, so a Learning run is refused until one of the
      two is saved.
    </p>
  );
}

function LoadFailed({ setting }) {
  if (isMissingSetting(setting)) {
    return (
      <p className="last:mb-0 text-sm text-muted-foreground">
        Voices for Learning can be chosen once the server update is in. Nothing else on this page
        waits for it.
      </p>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
    >
      <span>Learning voices: {setting.error}</span>
      <Button type="button" size="sm" variant="outline" onClick={setting.reload}>
        <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" /> Retry
      </Button>
    </div>
  );
}

function LearningForm({ setting, podcastVoices, voices, player }) {
  const value = setting.value ?? {};
  const maya = value.Maya ?? '';
  const elena = value.Elena ?? '';
  const narrator = value[NARRATOR] ?? '';
  const same = maya !== '' && maya === elena;
  const stored = learningVoicesSaved(setting);
  const ready = maya !== '' && elena !== '' && !same;
  const update = (speaker, voiceId) => setting.setValue({ ...value, [speaker]: voiceId });
  const submit = (event) => {
    event.preventDefault();
    if (!ready) return;
    setting.save({ Maya: maya, Elena: elena, ...(narrator ? { [NARRATOR]: narrator } : {}) });
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      {setting.meta.exists ? <StoredState meta={setting.meta} /> : null}
      {stored ? null : <NothingChosen podcastVoices={podcastVoices} />}
      <div className="grid gap-4 sm:grid-cols-2">
        {PODCAST_HOSTS.map((host) => (
          <VoiceSelect
            key={host}
            id={`learning-voice-${host}`}
            label={`${host} in Learning`}
            value={value[host] ?? ''}
            voices={voices}
            disabled={setting.saving}
            onChange={(voiceId) => update(host, voiceId)}
            player={player}
          />
        ))}
        <VoiceSelect
          id="learning-voice-Narrator"
          label="Narrator (optional)"
          value={narrator}
          voices={voices}
          emptyLabel="Same voice as Maya"
          disabled={setting.saving}
          onChange={(voiceId) => update(NARRATOR, voiceId)}
          player={player}
        />
      </div>
      {same ? (
        <p className="last:mb-0 text-xs text-destructive">
          Maya and Elena need different voices, so a listener can tell the hosts apart.
        </p>
      ) : null}
      <SaveRow saving={setting.saving} disabled={!ready}>
        {hasBothHosts(podcastVoices) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={setting.saving}
            onClick={() =>
              setting.setValue({ Maya: podcastVoices.Maya, Elena: podcastVoices.Elena })
            }
          >
            Copy podcast voices
          </Button>
        ) : null}
        {stored && hasBothHosts(podcastVoices) ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={setting.saving}
            title="Clears the Learning voices, so Learning is read in the podcast voices"
            onClick={() => setting.save({ Maya: '', Elena: '' })}
          >
            Use the podcast voices
          </Button>
        ) : null}
      </SaveRow>
    </form>
  );
}

/**
 * @param {object} props
 * @param {object} props.setting the card's useSetting('learning-voices')
 * @param {object|null} props.podcastVoices the saved podcast voices, or null
 * @param {object} props.voiceList the card's useVoiceList
 */
export default function LearningVoices({ setting, podcastVoices, voiceList }) {
  const player = usePreviewPlayer();
  const ready = !setting.loading && !setting.error;
  return (
    <section
      aria-labelledby="learning-voices-heading"
      className="space-y-3 rounded-xl border border-border p-4"
    >
      <SectionHeading
        as="h4"
        id="learning-voices-heading"
        className="font-medium"
        title="Learning voices"
      >
        The voices Listen &amp; Learn is read in. Leave them empty to use the podcast voices. A book
        can still name voices of its own in the Library. The narrator reads a chapter made from
        text; without a voice of its own it is read in Maya&apos;s.
      </SectionHeading>
      {setting.loading ? (
        <p className="last:mb-0 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the Learning
          voices…
        </p>
      ) : null}
      {!setting.loading && setting.error ? <LoadFailed setting={setting} /> : null}
      {ready ? (
        <LearningForm
          setting={setting}
          podcastVoices={podcastVoices}
          voices={voicesOf(voiceList.list)}
          player={player}
        />
      ) : null}
      {player.error ? (
        <p className="last:mb-0 text-xs text-destructive">Preview: {player.error}</p>
      ) : null}
    </section>
  );
}
