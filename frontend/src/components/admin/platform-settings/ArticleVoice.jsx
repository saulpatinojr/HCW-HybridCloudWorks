/**
 * Article voice: the one voice articles are read in, and how many credits they
 * may use in a month (ADR 0056).
 *
 *   GET/PUT cms/platform-settings/article-voice   { voiceId, monthlyCredits }
 *
 * There is no fallback: until a voice is saved here no article is read aloud.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import RoleGate from '@/components/admin/RoleGate';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Loader2, Save } from 'lucide-react';
import SettingLoadFailed from './SettingLoadFailed';
import { StoredState } from './settingShared';
import { usePreviewPlayer } from './VoicePreview';
import VoiceSelect, { voicesOf } from './VoiceSelect';

const MAX_CREDITS = 10_000_000;

/** The typed limit as a whole number in range, or null. */
export function creditsFrom(typed) {
  const text = String(typed ?? '').trim();
  const value = /^\d+$/.test(text) ? Number(text) : NaN;
  return value <= MAX_CREDITS ? value : null;
}

function ArticleForm({ setting, voices, player }) {
  const value = setting.value ?? {};
  const voiceId = value.voiceId ?? '';
  const credits = creditsFrom(value.monthlyCredits);
  const update = (patch) => setting.setValue({ ...value, ...patch });
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (credits !== null) setting.save({ voiceId, monthlyCredits: credits });
      }}
    >
      {setting.meta.exists ? <StoredState meta={setting.meta} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <VoiceSelect
          id="article-voice"
          label="Voice for articles"
          playLabel="the article voice"
          value={voiceId}
          voices={voices}
          emptyLabel="None: articles are not read"
          disabled={setting.saving}
          onChange={(next) => update({ voiceId: next })}
          player={player}
        />
        <div className="space-y-1">
          <Label htmlFor="article-monthly-credits">Most credits a month</Label>
          <Input
            id="article-monthly-credits"
            inputMode="numeric"
            value={value.monthlyCredits ?? ''}
            disabled={setting.saving}
            aria-describedby="article-monthly-credits-hint"
            aria-invalid={credits === null}
            onChange={(event) => update({ monthlyCredits: event.target.value })}
          />
          <p id="article-monthly-credits-hint" className="mb-0 text-sm text-muted-foreground">
            {credits === null
              ? 'Type a whole number, for example 20000.'
              : 'For articles only. A character read is about one credit.'}
          </p>
        </div>
      </div>
      <div className="flex justify-end pt-2">
        <RoleGate minRole="publisher" reason="Saving the article voice needs the publisher role.">
          <Button type="submit" size="sm" disabled={setting.saving || credits === null}>
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />
            Save
          </Button>
        </RoleGate>
      </div>
    </form>
  );
}

export default function ArticleVoice({ setting, voiceList }) {
  const player = usePreviewPlayer();
  return (
    <section
      aria-labelledby="article-voice-heading"
      className="space-y-3 rounded-xl border border-border p-4 md:p-6"
    >
      <SectionHeading
        as="h4"
        id="article-voice-heading"
        className="font-medium"
        title="Article voice"
      >
        The voice that reads an article when you press Audio on Live pages. To use your own, make an
        Instant Voice Clone under My Voices at ElevenLabs; it then appears first in this list. The
        limit keeps articles from using up what the podcast and Learning need.
      </SectionHeading>
      {setting.loading ? (
        <p className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the article voice…
        </p>
      ) : null}
      {!setting.loading && setting.error ? (
        <SettingLoadFailed
          setting={setting}
          name="Article voice"
          missing="The article voice can be chosen once the server update is in."
        />
      ) : null}
      {!setting.loading && !setting.error ? (
        <ArticleForm setting={setting} voices={voicesOf(voiceList.list)} player={player} />
      ) : null}
      {player.error ? (
        <p className="mb-0 text-sm text-destructive">Preview: {player.error}</p>
      ) : null}
    </section>
  );
}
