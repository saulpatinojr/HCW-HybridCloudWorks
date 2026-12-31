/**
 * The captures window of the Second Brain (#2476): what agent keys sent, what
 * the router did with each one and why, how much of it became notes, the
 * router's two switches, and what the news is about. The router decides by
 * itself; the things to press are the two switches, rescue, route again, and
 * "Make this a note" for a capture that is held.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { captureApi } from '@/lib/brainApi';
import CaptureList from './CaptureList';
import ErrorNote from './ErrorNote';
import NewsSignals from './NewsSignals';
import { beeTime } from './beeParts';
import { rateSentence } from './captureWords';

/** A merge puts the website live before the server: an older server has no such route and answers a bare 404. */
const wordsFor = (error) =>
  error.status === 404 && !error.code
    ? 'Not ready yet: the server for this is not deployed yet. It works after the next server deploy.'
    : error.message;

/** The window's data and its actions, one request at a time. */
function useCaptures() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // The captures asked about since the lists were last read.
  const [asked, setAsked] = useState([]);
  const run = useCallback(async (work) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  }, []);
  const load = useCallback(async () => {
    setData(await captureApi.overview());
    setAsked([]);
  }, []);
  useEffect(() => {
    Promise.resolve().then(() => run(load));
  }, [run, load]);

  const setRouter = (change) =>
    run(async () => {
      const { router } = await change();
      setData((old) => ({ ...old, router }));
    });
  const setPaused = (paused) => setRouter(() => captureApi.setPaused(paused));
  const setReadPages = (readPages) => setRouter(() => captureApi.setReadPages(readPages));
  const rescue = (receiptId) =>
    run(async () => {
      await captureApi.rescue(receiptId);
      await load();
      setNotice('Rescued. It is held under Proposed areas now.');
    });
  const makeNote = (receiptId, tags) =>
    run(async () => {
      const { joined } = await captureApi.makeNote(receiptId, tags);
      await load();
      setNotice(
        joined
          ? 'You had a note with these words, so it was added there. That note keeps its own tags.'
          : 'It is a private note now. It is under Recently admitted, with a button that opens it.'
      );
    });
  const routeAgain = (receiptId) =>
    run(async () => {
      const { queued } = await captureApi.routeAgain(receiptId);
      setAsked((old) => [...old, receiptId]);
      setNotice(
        queued
          ? 'The router will look at it again. Press Refresh in a minute.'
          : 'The router was asked a moment ago. Press Refresh in a minute.'
      );
    });
  return {
    data,
    busy,
    error,
    notice,
    asked,
    refresh: () => run(load),
    setPaused,
    setReadPages,
    rescue,
    makeNote,
    routeAgain,
  };
}

/** Whether the router may read the page behind a saved link. An older server does not say, so nothing is drawn. */
function ReadPagesSwitch({ on, busy, onChange }) {
  if (typeof on !== 'boolean') return null;
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="space-y-1 text-sm">
        <label htmlFor="captures-read-pages" className="font-medium">
          Read saved pages
        </label>
        <p id="captures-read-pages-hint" className="mb-0 text-muted-foreground">
          When a link you saved does not fit a tag by its own words, the router opens the page and
          looks for tag words in its title and description. This site then asks that website for the
          full address you saved, so do not save one-time links, such as a sign-in link. No AI is
          used, and nothing from the page is written in your notes.
        </p>
      </div>
      <Switch
        id="captures-read-pages"
        aria-describedby="captures-read-pages-hint"
        checked={on}
        disabled={busy}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function RouterCard({ data, busy, onSetPaused, onSetReadPages }) {
  const { paused, changedAt } = data.router;
  return (
    <div className="space-y-3 rounded-xl border p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="type-card-title">Router</h3>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onSetPaused(!paused)}>
          {paused ? 'Resume' : 'Pause'}
        </Button>
      </div>
      <p className="text-sm">
        {paused
          ? `Paused since ${beeTime(changedAt)}. New captures are kept, and wait until you resume and route them again.`
          : 'Running. Each new capture is decided soon after it comes in.'}
      </p>
      <p className="text-sm text-muted-foreground">{rateSentence(data)}</p>
      <ReadPagesSwitch on={data.router.readPages} busy={busy} onChange={onSetReadPages} />
    </div>
  );
}

function Lists({ data, ...actions }) {
  const { received, admitted, proposed, dropped } = data.lists;
  return (
    <>
      {received.items.length > 0 && (
        <CaptureList title="Waiting" list={received} {...actions}>
          Nothing decided these yet. One that came in just now is decided by itself. An older one
          stays here until you press Route again.
        </CaptureList>
      )}
      <CaptureList
        title="Recently admitted"
        list={admitted}
        empty="No capture has become a note yet."
        {...actions}
      >
        These are private notes now, in your Inbox unless you filed them.
      </CaptureList>
      <CaptureList
        title="Proposed areas"
        list={proposed}
        empty="Nothing is held for you."
        {...actions}
      >
        Held, and not in your notes. The router was not sure of the tag, or no tag you have fits.
        Make this a note keeps one, with the tags you pick.
      </CaptureList>
      <CaptureList title="Dropped" list={dropped} empty="Nothing was dropped." {...actions}>
        Too little to keep as a note. The text is still stored. Rescue holds it under Proposed
        areas.
      </CaptureList>
    </>
  );
}

/** What a press did. It takes the focus, because the button that was pressed is gone or switched off by then. */
function Notice({ children }) {
  const line = useRef(null);
  useEffect(() => line.current.focus(), []);
  return (
    <p ref={line} role="status" tabIndex={-1} className="rounded-xl bg-low p-4 md:p-6">
      {children}
    </p>
  );
}

/** `onOpen` opens a note by its id. */
export default function CapturesPanel({ onOpen }) {
  const page = useCaptures();
  const { data, busy, error, notice, asked } = page;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-section-title">Captures</h2>
        <Button variant="ghost" size="sm" disabled={busy} onClick={page.refresh}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data && !error && <p role="status">Reading what your agents sent…</p>}
      {notice && <Notice>{notice}</Notice>}
      {data && (
        <>
          <RouterCard
            data={data}
            busy={busy}
            onSetPaused={page.setPaused}
            onSetReadPages={page.setReadPages}
          />
          <Lists
            data={data}
            busy={busy}
            asked={asked}
            onOpen={onOpen}
            noteTags={data.noteTags}
            mostNoteTags={data.mostNoteTags}
            onRescue={page.rescue}
            onMakeNote={page.makeNote}
            onRouteAgain={page.routeAgain}
          />
          <NewsSignals signals={data.signals} />
        </>
      )}
    </div>
  );
}
