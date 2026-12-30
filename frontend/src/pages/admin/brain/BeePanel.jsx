/**
 * What Bee brings in (ADR 0058), on the Bee page and on the Bee view of the
 * Second Brain: what must stay out, how the
 * last collection went, the voice notes a hold word stopped, and the
 * conversations that wait for Keep or Dismiss. Conversations are read live
 * from Bee; nothing of theirs is stored until Keep is pressed.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { beeApi } from '@/lib/brainApi';
import BeeConversation from './BeeConversation';
import BeeHoldWords from './BeeHoldWords';
import ErrorNote from './ErrorNote';
import { HoldWordNote, beeTime } from './beeParts';

const KEYS_TAB = '/admin/integrations?tab=keys';
const RUNBOOK =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/bee.md';

/** How the last run went, in one sentence. */
export function lastRunSentence({ lastRunAt, lastCounts, pending }) {
  if (!lastRunAt) return 'No voice notes have been collected yet.';
  const { saved = 0, updated = 0, held = 0 } = lastCounts || {};
  const found = [
    saved && `${saved} new`,
    updated && `${updated} updated`,
    held && `${held} held back`,
  ].filter(Boolean);
  const left = pending ? ` ${pending} more to look at next time.` : '';
  return `Last looked ${beeTime(lastRunAt)}: ${found.join(', ') || 'nothing new'}.${left}`;
}

function NotConnected() {
  return (
    <div className="space-y-3 rounded-xl border p-4 md:p-6">
      <p className="font-medium">Bee is not connected yet.</p>
      <p className="text-sm text-muted-foreground">
        Make a token with Bee’s own tool, then paste it on the Keys tab. The steps are in the guide.
      </p>
      <div className="flex flex-wrap gap-4">
        <Link className="underline" to={KEYS_TAB}>
          Open Keys
        </Link>
        <a className="underline" href={RUNBOOK} target="_blank" rel="noreferrer">
          Read the guide
        </a>
      </div>
    </div>
  );
}

function CollectCard({ overview, busy, onCollect }) {
  const ready = overview.holdWords.length > 0;
  return (
    <div className="space-y-3 rounded-xl border p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="type-card-title">Voice notes</h3>
        <Button size="sm" variant="outline" disabled={busy || !ready} onClick={onCollect}>
          {busy ? 'Collecting…' : 'Collect now'}
        </Button>
      </div>
      <p className="text-sm">{lastRunSentence(overview)}</p>
      <p className="text-sm text-muted-foreground">
        {overview.timerOn
          ? 'New voice notes come into the Inbox every 30 minutes.'
          : 'The 30 minute timer is off, so voice notes come in only when you press Collect now.'}
      </p>
      {overview.lastError && <ErrorNote>{overview.lastError.message}</ErrorNote>}
    </div>
  );
}

/** One voice note that a hold word kept out, with its text read live from Bee. */
function HeldNote({ note, onDecide }) {
  const [busy, setBusy] = useState(false);
  const decide = async (action) => {
    setBusy(true);
    await onDecide(note, action);
    setBusy(false);
  };
  return (
    <li className="space-y-3 rounded-xl border bg-card p-4 md:p-6">
      {!note.unreadable && (
        <p className="text-sm text-muted-foreground">{beeTime(note.recordedAt)}</p>
      )}
      <p className="whitespace-pre-wrap break-words">
        {note.unreadable ? 'Bee could not show this one just now. Try again later.' : note.text}
      </p>
      <HoldWordNote words={note.holdWords} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || note.unreadable} onClick={() => decide('keep')}>
          Save it anyway
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('dismiss')}>
          Dismiss
        </Button>
      </div>
    </li>
  );
}

const without = (list, id) => list.filter((item) => item.id !== id);

/** The waiting lists, their next page, and the last thing dismissed (for Undo). */
function useWaiting(enabled, setError) {
  const [lists, setLists] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (cursor = null) => {
      setLoading(true);
      try {
        const page = await beeApi.waiting(cursor);
        setLists((old) =>
          cursor && old
            ? {
                ...old,
                cursor: page.cursor,
                conversations: [...old.conversations, ...page.conversations],
              }
            : page
        );
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [setError]
  );
  useEffect(() => {
    if (enabled) Promise.resolve().then(() => load());
  }, [enabled, load]);
  const drop = (kind, id) => setLists((old) => ({ ...old, [kind]: without(old[kind], id) }));
  return { lists, loading, load, drop };
}

function Notice({ notice, onOpen, onUndo }) {
  if (!notice) return null;
  return (
    <p role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-low p-4 md:p-6">
      <span>{notice.text}</span>
      {notice.noteId && (
        <Button size="sm" variant="outline" onClick={() => onOpen(notice.noteId)}>
          Open the note
        </Button>
      )}
      {notice.undo && (
        <Button size="sm" variant="outline" onClick={onUndo}>
          Undo
        </Button>
      )}
    </p>
  );
}

function WaitingLists({ waiting, onDecideNote, onKept, onDismissed, onError }) {
  const { lists, loading, load } = waiting;
  if (!lists) {
    return loading ? <p role="status">Asking Bee what is waiting…</p> : null;
  }
  return (
    <>
      {lists.heldNotes?.length > 0 && (
        <section className="space-y-3" aria-label="Held voice notes">
          <SectionHeading as="h3" title="Held by a hold word">
            These voice notes hold one of your words, so they were not saved. You see them live from
            Bee.
          </SectionHeading>
          <ul className="space-y-3">
            {lists.heldNotes.map((note) => (
              <HeldNote key={note.id} note={note} onDecide={onDecideNote} />
            ))}
          </ul>
          {lists.moreHeld && (
            <p className="text-sm text-muted-foreground">
              More are waiting. They show as you decide these.
            </p>
          )}
        </section>
      )}
      <section className="space-y-3" aria-label="Conversations">
        <SectionHeading as="h3" title="Conversations">
          Shown live from Bee. Nothing is stored here until you press Keep.
        </SectionHeading>
        <ul className="space-y-3">
          {lists.conversations.map((item) => (
            <BeeConversation
              key={item.id}
              item={item}
              onKept={onKept}
              onDismissed={onDismissed}
              onError={onError}
            />
          ))}
          {!lists.conversations.length && (
            <li className="rounded-xl bg-low p-4 text-muted-foreground md:p-6">
              {lists.cursor
                ? 'Nothing to decide in the newest ones.'
                : 'No conversations are waiting for you.'}
            </li>
          )}
        </ul>
        {lists.cursor && (
          <Button variant="outline" disabled={loading} onClick={() => load(lists.cursor)}>
            {loading ? 'Loading…' : 'Load older conversations'}
          </Button>
        )}
      </section>
    </>
  );
}

/** `title` is the panel's own heading: the Bee page has "Bee" as its h1, so it names the content. */
export default function BeePanel({ onOpen, onSaved, title = 'Bee' }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [collecting, setCollecting] = useState(false);
  const waiting = useWaiting(overview?.connected === true, setError);
  useEffect(() => {
    let alive = true;
    beeApi
      .overview()
      .then((data) => alive && setOverview(data))
      .catch((err) => {
        // A merge puts the website live before the server: an older server has no such route.
        const message =
          err.status === 404
            ? 'Not ready yet: this view works after the next server deploy.'
            : err.message;
        if (alive) setError(message);
      });
    return () => {
      alive = false;
    };
  }, []);
  // Runs one action with the old error cleared and a new one shown.
  const attempt = async (work) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message);
    }
  };
  const collect = async () => {
    setCollecting(true);
    setNotice(null);
    await attempt(async () => {
      setOverview(await beeApi.collect());
      onSaved();
      await waiting.load();
    });
    setCollecting(false);
  };
  const decideNote = (note, action) =>
    attempt(async () => {
      await beeApi.decideVoiceNote(note.id, action);
      waiting.drop('heldNotes', note.id);
      if (action === 'keep') {
        setNotice({ text: 'Saved in your Inbox.' });
        onSaved();
      } else {
        setNotice({
          text: 'Voice note dismissed. Nothing was saved.',
          undo: () => beeApi.decideVoiceNote(note.id, 'restore'),
        });
      }
    });
  const kept = (item, saved, already) => {
    waiting.drop('conversations', item.id);
    setNotice({
      text: already
        ? `This was saved already, as “${saved.title}”, from an earlier press. The changes you made just now are not in it. Open the note to make them.`
        : `Saved in your Inbox: ${saved.title}.`,
      noteId: saved.id,
    });
    onSaved();
  };
  const dismissed = (item) => {
    waiting.drop('conversations', item.id);
    setNotice({
      text: 'Conversation dismissed. Nothing was saved.',
      undo: () => beeApi.decideConversation(item.id, 'restore'),
    });
  };
  const undo = () =>
    attempt(async () => {
      await notice.undo();
      setNotice(null);
      await waiting.load();
    });

  return (
    <div className="space-y-6">
      <h2 className="type-section-title">{title}</h2>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!overview && !error && <p role="status">Checking your Bee…</p>}
      {overview && (
        <>
          {!overview.connected && <NotConnected />}
          <BeeHoldWords
            words={overview.holdWords}
            onSaved={(holdWords) => setOverview((old) => ({ ...old, holdWords }))}
          />
          {overview.connected && (
            <CollectCard overview={overview} busy={collecting} onCollect={collect} />
          )}
          <Notice notice={notice} onOpen={onOpen} onUndo={undo} />
          <WaitingLists
            waiting={waiting}
            onDecideNote={decideNote}
            onKept={kept}
            onDismissed={dismissed}
            onError={setError}
          />
        </>
      )}
    </div>
  );
}
