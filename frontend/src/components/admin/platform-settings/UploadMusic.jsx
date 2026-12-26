/**
 * The owner's own music file as an intro (ADR 0056): choose the file, pick 3
 * to 10 seconds of it, hear that part, then send it.
 *
 *   PUT cms/intro-music/upload   the part, as raw samples (lib/introClip.js)
 *
 * The rest of the file never leaves the browser. What was sent becomes the
 * newest music on the card, where it is saved like music that was made there.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { putBytes } from '@/lib/api';
import { cutPart, openMusic, partProblem, wavOf } from '@/lib/introClip';

const UPLOAD_ROUTE = 'cms/intro-music/upload';
const numberIn = (typed) => (typed.trim() === '' ? NaN : Number(typed));

/** The part as a sound the page can play. `null` while it is being cut or cannot be. */
function usePart(music, { start, seconds, problem }) {
  const [part, setPart] = useState(null);
  const key = problem ? null : `${start}:${seconds}`;
  useEffect(() => {
    if (!key) return undefined;
    let gone = false;
    let url = null;
    cutPart(music, { start, seconds })
      .then((samples) => {
        if (gone) return;
        url = URL.createObjectURL(wavOf(samples));
        setPart({ music, key, samples, url });
      })
      .catch(() => {});
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [music, key, start, seconds]);
  return part && part.music === music && part.key === key ? part : null;
}

function Seconds({ id, label, describedBy, ...input }) {
  return (
    <div className="w-28 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" min={0} aria-describedby={describedBy} {...input} />
    </div>
  );
}

function ChoosePart({ opened, limits, busy, send, close }) {
  const { music, name } = opened;
  const [from, setFrom] = useState('0');
  const [length, setLength] = useState('5');
  const start = numberIn(from);
  const seconds = numberIn(length);
  const problem = partProblem({ start, seconds, duration: music.duration, limits });
  const part = usePart(music, { start, seconds, problem });
  const note = problem || `The file is ${Math.floor(music.duration)} seconds long.`;
  return (
    <div className="space-y-3">
      <p className="mb-0 break-words text-sm">{name}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Seconds
          id="intro-part-start"
          label="Start at"
          step="0.1"
          value={from}
          describedBy="intro-part-note"
          onChange={(event) => setFrom(event.target.value)}
        />
        <Seconds
          id="intro-part-length"
          label="Length"
          value={length}
          describedBy="intro-part-note"
          onChange={(event) => setLength(event.target.value)}
        />
      </div>
      <p
        id="intro-part-note"
        role={problem ? 'alert' : undefined}
        className={`mb-0 text-xs ${problem ? 'text-warn' : 'text-muted-foreground'}`}
      >
        {note}
      </p>
      {part ? (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio controls src={part.url} aria-label="The part you chose" className="h-10 w-full" />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!part || Boolean(busy)}
          onClick={() => send(part.samples)}
        >
          {busy === 'upload' ? 'Sending…' : 'Use this part'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={Boolean(busy)} onClick={close}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The chosen file, opened. Only the newest choice counts. */
function useMusicFile() {
  const [state, setState] = useState({});
  const newest = useRef(0);
  const set = (next) => {
    newest.current += 1;
    setState(next);
    return newest.current;
  };
  const open = async (file) => {
    if (!file) return;
    const mine = set({ opening: true });
    const next = await openMusic(file).then(
      (music) => ({ opened: { music, name: file.name, id: mine } }),
      (error) => ({ error: error.message })
    );
    if (newest.current === mine) setState(next);
  };
  return { ...state, open, close: () => set({}) };
}

/**
 * @param {{ limits: object, busy: ?string, act: Function }} props the card's limits, the action in flight, and its runner
 */
export default function UploadMusic({ limits, busy, act }) {
  const file = useMusicFile();
  const input = useRef(null);
  const send = (samples) =>
    act('upload', async () => {
      const { intro } = await putBytes(UPLOAD_ROUTE, samples);
      file.close();
      return intro;
    });
  return (
    <section aria-label="Your own music" className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept="audio/*,.mp3,.m4a,.wav"
          className="sr-only"
          tabIndex={-1}
          aria-label="Music file"
          onChange={(event) => {
            file.open(event.target.files?.[0]);
            // The same file can be chosen again.
            event.target.value = '';
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={Boolean(busy) || file.opening}
          onClick={() => input.current?.click()}
        >
          {file.opening ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          {file.opening ? 'Opening…' : 'Upload music'}
        </Button>
        <p className="mb-0 text-xs text-muted-foreground">
          Use only music you made or have a licence to publish.
        </p>
      </div>
      {file.error ? (
        <p role="alert" className="mb-0 text-sm text-destructive">
          {file.error}
        </p>
      ) : null}
      {file.opened ? (
        <ChoosePart
          key={file.opened.id}
          opened={file.opened}
          limits={limits}
          busy={busy}
          send={send}
          close={file.close}
        />
      ) : null}
    </section>
  );
}
