/**
 * The captures window of the Second Brain (#2476): what agent keys sent, what
 * the router did with each one and why, how much of it became notes, the
 * router's pause, and what the news is about. The router decides by itself; the
 * things to press are pause, rescue, route again, and "Make this a note" for a
 * capture that is held.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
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

  const setPaused = (paused) =>
    run(async () => {
      const { router } = await captureApi.setPaused(paused);
      setData((old) => ({ ...old, router }));
    });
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
    rescue,
    makeNote,
    routeAgain,
  };
}

function RouterCard({ data, busy, onSetPaused }) {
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
      {notice && (
        <p role="status" className="rounded-xl bg-low p-4 md:p-6">
          {notice}
        </p>
      )}
      {data && (
        <>
          <RouterCard data={data} busy={busy} onSetPaused={page.setPaused} />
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
