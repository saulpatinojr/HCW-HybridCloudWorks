/**
 * A book's own voices (ADR 0033 §4, ADR 0055): an ElevenLabs voice for each
 * host and for a narrator, and the language. All may stay empty: the book is
 * then read in the Learning voices, chosen once for every book. The model is
 * the Listen & Learn speech task's.
 *
 * The voices listed are the ones the ElevenLabs key may use, read from
 * `GET cms/podcast/elevenlabs/voices`. A book saved before ADR 0055 holds
 * older voice names (`Kore`); they mean "nothing chosen", so they are shown
 * as empty and are not sent back once the owner changes a voice.
 *
 * A server from before ADR 0055 cannot use these voices. The fields are then
 * replaced by a sentence, and the rest of the book's form works as before.
 */
import React from 'react';
import { Input } from '@/components/ui/input';
import AdminField from '@/components/admin/shared/AdminField';
import { tabHref } from '@/components/admin/ai-engine/tabs';
import { useVoiceList } from '@/components/admin/platform-settings/PodcastVoices';
import { usePreviewPlayer } from '@/components/admin/platform-settings/VoicePreview';
import VoiceSelect, { voicesOf } from '@/components/admin/platform-settings/VoiceSelect';
import { AUDIO_SETTINGS_HREF, hasLearningVoices, isElevenLabsVoice } from './episodeView';

const LINK = 'text-primary underline underline-offset-4';

const chosen = (value) => (isElevenLabsVoice(value) ? value : '');

/** The stored voice with only its ElevenLabs voices kept, ready to be changed and sent. */
export function ownVoices(voice) {
  return {
    ...voice,
    provider: 'auto',
    speakers: { Maya: chosen(voice?.speakers?.Maya), Elena: chosen(voice?.speakers?.Elena) },
    narrator: chosen(voice?.narrator),
  };
}

/** Why there are no voice fields to show yet, or null when there are. */
function notReady(catalog) {
  if (!catalog) return 'Reading the voices…';
  if (catalog.error) return `The voices could not be read: ${catalog.error}`;
  if (!hasLearningVoices(catalog)) {
    return 'A book can be given ElevenLabs voices once the server update is in. Its voice stays as it is until then.';
  }
  return null;
}

/**
 * @param {object} props
 * @param {object} props.value the voice settings object
 * @param {(next: object) => void} props.onChange
 * @param {object|null} props.catalog the speech-options response
 * @param {string} [props.idPrefix]
 */
export default function VoiceSettingsFields({ value, onChange, catalog, idPrefix = 'voice' }) {
  const waiting = notReady(catalog);
  const listing = useVoiceList(!waiting);
  const player = usePreviewPlayer();
  if (waiting) return <p className="last:mb-0 text-xs text-muted-foreground">{waiting}</p>;

  const voice = ownVoices(value);
  const { speakers } = voice;
  const set = (patch) => onChange({ ...voice, ...patch });
  const same = speakers.Maya !== '' && speakers.Maya === speakers.Elena;
  const shared = { voices: voicesOf(listing.list), emptyLabel: 'Learning voice', player };
  const problem = listing.error || listing.list?.voicesError || player.error;

  return (
    <div className="space-y-3">
      <p className="last:mb-0 text-xs text-muted-foreground">
        Leave a voice empty to use the one chosen for Learning under{' '}
        <a href={AUDIO_SETTINGS_HREF} className={LINK}>
          Settings → Audio
        </a>
        . The model is chosen under{' '}
        <a href={tabHref('routing')} className={LINK}>
          AI Engine → Tasks
        </a>
        .
      </p>
      {problem ? (
        <p role="alert" className="last:mb-0 text-xs text-destructive">
          ElevenLabs voices: {problem}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <VoiceSelect
          id={`${idPrefix}-maya`}
          label="Host Maya"
          value={speakers.Maya}
          onChange={(id) => set({ speakers: { ...speakers, Maya: id } })}
          {...shared}
        />
        <VoiceSelect
          id={`${idPrefix}-elena`}
          label="Host Elena"
          value={speakers.Elena}
          onChange={(id) => set({ speakers: { ...speakers, Elena: id } })}
          {...shared}
        />
        <VoiceSelect
          id={`${idPrefix}-narrator`}
          label="Narrator (text chapters)"
          value={voice.narrator}
          onChange={(id) => set({ narrator: id })}
          {...shared}
        />
        <AdminField id={`${idPrefix}-language`} label="Language">
          <Input
            id={`${idPrefix}-language`}
            value={voice.language || ''}
            onChange={(event) => set({ language: event.target.value })}
            placeholder="en-US"
          />
        </AdminField>
      </div>
      {same ? (
        <p className="last:mb-0 text-xs text-warn">
          Maya and Elena have the same voice, so a listener cannot tell the hosts apart.
        </p>
      ) : null}
    </div>
  );
}
