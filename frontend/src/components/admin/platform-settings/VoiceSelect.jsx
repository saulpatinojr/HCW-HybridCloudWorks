/**
 * One speaker's voice: a labelled pull-down of the ElevenLabs voices the key
 * may list, with a button that plays the chosen one. Shared by the Podcast
 * voices and Learning voices pickers and by a book's own voices.
 *
 * A voice the plan does not allow is listed, switched off, with the reason.
 * A saved voice that is no longer in the list keeps its own line, so opening
 * a form never loses a choice.
 */
import React from 'react';
import { Label } from '@/components/ui/label';
import { SELECT_CLASS } from './settingShared';
import { PlayButton } from './VoicePreview';

/** "Talia — female, american, young": the name and the labels a host is chosen by. */
export function voiceLabel(voice) {
  const labels = voice?.labels ?? {};
  const traits = [labels.gender, labels.accent, labels.age].filter(Boolean).join(', ');
  return traits ? `${voice.name} — ${traits}` : voice.name;
}

/** What ElevenLabs has said about its own Default voices (docs, "Voices", read 2026-12-26). */
export const DEFAULT_ENDS = 'last day 31 December 2026';

const isOwn = (voice) => voice.type === 'own';
/** What is said beside a voice in the pull-down: that it is about to end, or why it cannot be used. */
const noteOf = (voice) => {
  if (!voice.usable) return voice.unavailableReason;
  return voice.type === 'default' ? DEFAULT_ENDS : null;
};
const optionLabel = (voice) => [voiceLabel(voice), noteOf(voice)].filter(Boolean).join(' — ');

/** The voices of a listing, the account's own first; an empty list when there is none. */
export function voicesOf(list) {
  const voices = Array.isArray(list?.voices) ? list.voices : [];
  return [...voices.filter(isOwn), ...voices.filter((voice) => !isOwn(voice))];
}

function VoiceGroup({ label, voices }) {
  if (voices.length === 0) return null;
  return (
    <optgroup label={label}>
      {voices.map((voice) => (
        <option key={voice.voiceId} value={voice.voiceId} disabled={!voice.usable}>
          {optionLabel(voice)}
        </option>
      ))}
    </optgroup>
  );
}

/**
 * @param {object} props
 * @param {string} props.id
 * @param {string} props.label the speaker
 * @param {string} [props.playLabel] what the Play button plays, when the label is not a speaker's name
 * @param {string} props.value the chosen voice id, or ''
 * @param {object[]} props.voices the listing's voices
 * @param {string} [props.emptyLabel] what no choice means
 * @param {boolean} [props.disabled]
 * @param {(voiceId: string) => void} props.onChange
 * @param {object} props.player usePreviewPlayer()
 */
export default function VoiceSelect({
  id,
  label,
  value,
  voices,
  playLabel = `${label}'s voice`,
  emptyLabel = 'Choose a voice…',
  disabled = false,
  onChange,
  player,
}) {
  const chosen = voices.find((voice) => voice.voiceId === value);
  const ending = Boolean(chosen?.usable && chosen.type === 'default');
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <select
          id={id}
          className={SELECT_CLASS}
          value={value}
          disabled={disabled}
          aria-describedby={ending ? `${id}-ending` : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{emptyLabel}</option>
          {value && !chosen ? (
            <option value={value}>{`${value} (saved; not in this key's list)`}</option>
          ) : null}
          <VoiceGroup label="Your voices" voices={voices.filter((v) => v.usable && isOwn(v))} />
          <VoiceGroup
            label="Usable on this plan"
            voices={voices.filter((v) => v.usable && !isOwn(v))}
          />
          <VoiceGroup label="Not available on this plan" voices={voices.filter((v) => !v.usable)} />
        </select>
        {chosen ? <PlayButton voice={chosen} player={player} label={playLabel} /> : null}
      </div>
      {ending ? (
        <p id={`${id}-ending`} className="mb-0 text-xs text-warn">
          This is an ElevenLabs Default voice ({DEFAULT_ENDS}). Choose another one.
        </p>
      ) : null}
    </div>
  );
}
