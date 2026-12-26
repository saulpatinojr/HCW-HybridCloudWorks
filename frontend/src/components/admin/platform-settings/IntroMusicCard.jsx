/**
 * Intro music: describe a short instrumental, make it, listen, save it, and
 * choose which new episodes start with it (ADR 0056).
 *
 *   GET/PUT/DELETE cms/intro-music               the record, save and switches, remove
 *   GET            cms/intro-music/tracks/{id}   listen
 *   job            make-intro-music { prompt, seconds }
 *   job            describe-intro-music { trackId }   describe the owner's own file
 *
 * A new attempt never changes the saved music. An episode that already exists
 * never changes either.
 */
import React, { useState } from 'react';
import { Loader2, Music, Save, Trash2, WandSparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import ConfirmModal from '@/components/admin/ConfirmModal';
import CardHeading from '@/components/admin/shared/CardHeading';
import PrivateAudio from '@/components/admin/shared/PrivateAudio';
import { useMadeRecord } from '@/components/admin/shared/useMadeRecord';
import { getJSON, sendJSON } from '@/lib/api';
import { runJob } from '@/lib/jobs';
import { textAfterPick, wroteAfterPick } from '@/lib/pickedText';
import { isMissingRoute } from '@/lib/serverRoute';
import UploadMusic from './UploadMusic';

export const INTRO_ROUTE = 'cms/intro-music';
const trackRoute = (id) => `${INTRO_ROUTE}/tracks/${id}`;
const POLL_MS = 10_000;
const MAX_WAIT_MS = 7 * 60 * 1000;

const USES = [
  { key: 'podcast', label: 'New podcast episodes' },
  { key: 'learning', label: 'New Learning episodes' },
];

const readIntro = async () => (await getJSON(INTRO_ROUTE)).intro;
const changeIntro = async (...change) => (await sendJSON(INTRO_ROUTE, ...change))?.intro;

function useIntroMusic(authReady) {
  const { record, readError, error, ...rest } = useMadeRecord({
    read: readIntro,
    ready: authReady,
    pollMs: POLL_MS,
  });
  const readFailed = readError ? readError.message || 'The intro music could not be read.' : null;
  return {
    ...rest,
    intro: record,
    missing: !record && isMissingRoute(readError),
    error: error ?? readFailed,
  };
}

async function runToEnd(type, payload, signal, failed) {
  const job = await runJob(type, payload, { signal, maxWaitMs: MAX_WAIT_MS });
  if (job.status !== 'succeeded') throw new Error(job.error || failed);
}
const makeMusic = (prompt, seconds, signal) =>
  runToEnd('make-intro-music', { prompt, seconds }, signal, 'The music was not made.');
const describeMusic = (trackId, signal) =>
  runToEnd('describe-intro-music', { trackId }, signal, 'The music was not described.');

/** What the record suggests for the description box: the newest music's own words. */
const wordsFor = ({ draft, saved }) => {
  const track = draft ?? saved;
  return track?.description || track?.prompt || '';
};

/**
 * The description box. New words from the record fill it when it is empty or
 * still holds what was filled before, never over the owner's own typing.
 */
function useDescription(intro) {
  const words = wordsFor(intro);
  const [box, setBox] = useState({ text: words, wrote: words, seen: words });
  if (words && words !== box.seen) {
    setBox({
      text: textAfterPick(box.text, box.wrote, words),
      wrote: wroteAfterPick(box.text, box.wrote, words),
      seen: words,
    });
  }
  return [box.text, (text) => setBox({ ...box, text, wrote: '' })];
}

const DESCRIBE = 'describe:';
const isDescribing = (busy, run) =>
  Boolean(busy?.startsWith(DESCRIBE)) || (run?.status === 'making' && run.kind === 'describe');

function MakeForm({ intro, error, busy, act, prompt, setPrompt }) {
  const { limits, run } = intro;
  const [typed, setTyped] = useState('5');
  const seconds = Number(typed);
  const text = prompt.trim();
  const lengthOk =
    Number.isInteger(seconds) && seconds >= limits.minSeconds && seconds <= limits.maxSeconds;
  const ready = lengthOk && text.length >= limits.minPrompt && text.length <= limits.maxPrompt;
  const working = busy === 'make' || isDescribing(busy, run) || run?.status === 'making';
  const making = working && !isDescribing(busy, run);
  const lengthNote = lengthOk
    ? `Uses about ${seconds * limits.creditsPerSecond} credits.`
    : `Choose ${limits.minSeconds} to ${limits.maxSeconds} seconds.`;
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) act('make', (signal) => makeMusic(text, seconds, signal));
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="intro-prompt">Describe the music</Label>
        <Textarea
          id="intro-prompt"
          rows={2}
          maxLength={limits.maxPrompt}
          value={prompt}
          disabled={making}
          placeholder="Warm electronic piano with a soft beat, calm and modern"
          aria-describedby="intro-prompt-hint"
          onChange={(event) => setPrompt(event.target.value)}
        />
        <p id="intro-prompt-hint" className="mb-0 text-xs text-muted-foreground">
          Say the mood and the instruments, in {limits.minPrompt} characters or more. Do not name an
          artist, a band or a song: ElevenLabs refuses those.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-28 space-y-1">
          <Label htmlFor="intro-seconds">Seconds</Label>
          <Input
            id="intro-seconds"
            type="number"
            min={limits.minSeconds}
            max={limits.maxSeconds}
            value={typed}
            disabled={making}
            aria-describedby="intro-seconds-note"
            aria-invalid={!lengthOk}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button type="submit" size="sm" disabled={!ready || Boolean(busy) || working}>
          {making ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Music className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          {making ? 'Making…' : 'Make'}
        </Button>
        <p
          id="intro-seconds-note"
          className="mb-0 text-xs text-muted-foreground"
          role={making ? 'status' : undefined}
        >
          {making ? 'This takes a minute or two.' : lengthNote}
        </p>
      </div>
      {run?.error && !working && run.error !== error ? (
        <p role="alert" className="mb-0 text-sm text-destructive">
          Last try: {run.error}
        </p>
      ) : null}
    </form>
  );
}

function Track({ track, title, children }) {
  return (
    <section aria-label={title} className="space-y-2 rounded-xl border border-border p-4">
      <h4 className="mb-0 text-sm font-medium">{title}</h4>
      <p className="mb-0 text-xs text-muted-foreground">
        {track.source === 'upload' ? 'From your own file' : track.prompt}
      </p>
      <PrivateAudio route={trackRoute(track.id)} label={title} />
      {children}
    </section>
  );
}

/** Have the owner's own file described, so new music can be made in its style. It costs credits. */
function Describe({ track, intro, busy, act, box }) {
  if (track.source !== 'upload') return null;
  if (track.description) {
    const used = box.prompt === track.description;
    return (
      <div className="space-y-2">
        <p className="mb-0 text-xs text-muted-foreground">
          {used
            ? 'Its description is in the box above. Edit it there, then press Make for new music in this style.'
            : `Its description: ${track.description}`}
        </p>
        {used ? null : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => box.setPrompt(track.description)}
          >
            Use this description
          </Button>
        )}
      </div>
    );
  }
  const describing =
    busy === DESCRIBE + track.id ||
    (isDescribing(null, intro.run) && intro.run.trackId === track.id);
  const noteId = `intro-describe-note-${track.id}`;
  const credits = track.durationSeconds * intro.limits.creditsPerSecond;
  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-describedby={noteId}
        disabled={Boolean(busy) || intro.run?.status === 'making'}
        onClick={() => act(DESCRIBE + track.id, (signal) => describeMusic(track.id, signal))}
      >
        {describing ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <WandSparkles className="mr-2 h-4 w-4" aria-hidden="true" />
        )}
        {describing ? 'Describing…' : 'Describe it'}
      </Button>
      <p id={noteId} className="mb-0 text-xs text-muted-foreground">
        Fills in the description above, so you can make new music in this style. Uses about{' '}
        {credits} credits. ElevenLabs checks the file for copyrighted music and keeps half the
        credits if it finds some. Some ElevenLabs plans may not offer this.
      </p>
    </div>
  );
}

function Switches({ intro, busy, act }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">Start with this music</legend>
      {USES.map(({ key, label }) => (
        <div key={key} className="flex items-center gap-3">
          <Switch
            id={`intro-${key}`}
            checked={intro.useFor[key]}
            disabled={Boolean(busy) || !intro.saved}
            onCheckedChange={(on) =>
              act('switch', () => changeIntro('PUT', { useFor: { [key]: on } }))
            }
          />
          <Label htmlFor={`intro-${key}`}>{label}</Label>
        </div>
      ))}
      <p className="mb-0 text-xs text-muted-foreground">
        {intro.saved
          ? 'Episodes you already have do not change.'
          : 'Save some music first, then turn it on.'}
      </p>
    </fieldset>
  );
}

function IntroBody({ intro, error, busy, act }) {
  const [asking, setAsking] = useState(false);
  const { draft, saved } = intro;
  const [prompt, setPrompt] = useDescription(intro);
  const describe = (track) => (
    <Describe track={track} intro={intro} busy={busy} act={act} box={{ prompt, setPrompt }} />
  );
  return (
    <div className="space-y-4">
      <MakeForm
        intro={intro}
        error={error}
        busy={busy}
        act={act}
        prompt={prompt}
        setPrompt={setPrompt}
      />
      {intro.canUpload ? <UploadMusic limits={intro.limits} busy={busy} act={act} /> : null}
      {draft ? (
        <Track track={draft} title="Newest, not saved">
          <Button
            type="button"
            size="sm"
            disabled={Boolean(busy) || isDescribing(busy, intro.run)}
            onClick={() => act('save', () => changeIntro('PUT', { saveDraft: draft.id }))}
          >
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />
            {busy === 'save' ? 'Saving…' : 'Save this music'}
          </Button>
          {describe(draft)}
        </Track>
      ) : null}
      {saved ? (
        <Track track={saved} title="Saved music">
          {describe(saved)}
        </Track>
      ) : null}
      <Switches intro={intro} busy={busy} act={act} />
      {draft || saved ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={Boolean(busy) || intro.run?.status === 'making'}
          onClick={() => setAsking(true)}
        >
          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Remove the music
        </Button>
      ) : null}
      <ConfirmModal
        open={asking}
        title="Remove the intro music?"
        description="The music is deleted and both switches go off. Episodes you already have keep theirs."
        confirmLabel="Remove"
        onConfirm={() => {
          setAsking(false);
          act('remove', () => changeIntro('DELETE'));
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

/** What the card holds before there is a record to show. */
function NoRecord({ error, load }) {
  if (error) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={load}>
        Try again
      </Button>
    );
  }
  return (
    <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the intro music…
    </p>
  );
}

function CardBody({ state }) {
  const { intro, missing, error, busy, act, load } = state;
  if (missing) {
    return (
      <p className="mb-0 text-sm text-muted-foreground">
        Intro music can be made once the server update is in.
      </p>
    );
  }
  return (
    <>
      {error ? (
        <p role="alert" className="mb-0 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {intro ? (
        <IntroBody intro={intro} error={error} busy={busy} act={act} />
      ) : (
        <NoRecord error={error} load={load} />
      )}
    </>
  );
}

export default function IntroMusicCard({ authReady }) {
  const state = useIntroMusic(authReady);
  return (
    <Card>
      <CardHeading icon={Music} title="Intro music">
        A short piece of music at the start of new episodes. Describe it, press Make, listen, then
        save it or try again. You can also upload music of your own and use a part of it, which
        costs nothing. ElevenLabs makes it from the same credits as the voices, on a paid plan only,
        and the key needs access to Music.
      </CardHeading>
      <CardContent className="space-y-4 pt-0">
        <CardBody state={state} />
      </CardContent>
    </Card>
  );
}
