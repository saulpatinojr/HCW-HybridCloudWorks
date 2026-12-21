/**
 * useCaptionEngine — which AI writes the Social Hub's captions, and what the
 * local model (Agentic AI, ADR 0052) has done for one piece of content.
 *
 * Cloud AI answers at once. Agentic AI runs on the owner's own computer, so a
 * caption under it is a queued job, and its answer arrives later as a draft
 * post. Two hooks:
 *
 * - `useCaptionEngine()` reads the engine once, when Compose opens. Compose
 *   holds it above the caption controls, so picking another page does not
 *   read it again (and the buttons do not flicker back to the cloud one).
 * - `useContentWork(contentId, engine, version)` reads the worker's drafts
 *   for the chosen content whatever the engine, so a draft the Dashboard
 *   links to is shown even after captions went back to Cloud AI. Under
 *   Agentic AI it also reads the job, and reads both again every 30 seconds
 *   while the job waits or runs, and a few times more after it succeeded
 *   until its draft is listed. Polling pauses while the browser tab is
 *   hidden and reads once when the tab is shown again.
 *
 * Against a server older than Agentic AI the status route is missing; the
 * engine is then Cloud AI, which is all that server can do. When the engine
 * cannot be read for another reason it stays unknown (null): the page offers
 * the cloud button, and if the server answers that Agentic AI is chosen,
 * `learnAgentic` switches the page over.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isServerTooOld, listAgenticJobs, readAgenticStatus } from '@/lib/agenticApi';
import { draftArrivedFor, engineOf, jobForContent, keepReadingJob } from '@/lib/agenticView';
import { listSocialPosts } from './publerApi';

export const CAPTION_TASK = 'socialCaption';
export const POLL_MS = 30_000;

/** The engine the server reports, 'cloud' for a server without the route, or null. */
export async function readCaptionEngine() {
  try {
    return engineOf(await readAgenticStatus(), CAPTION_TASK);
  } catch (error) {
    return isServerTooOld(error) ? 'cloud' : null;
  }
}

/** Drafts the worker wrote for one piece of content, newest first. */
export function agenticDraftsFor(posts, contentId) {
  return (Array.isArray(posts) ? posts : [])
    .filter((post) => post?.contentId === contentId && post?.source === 'agentic')
    .sort((a, b) =>
      String(b.aiEngine?.completedAt ?? b.createdAt ?? '').localeCompare(
        String(a.aiEngine?.completedAt ?? a.createdAt ?? '')
      )
    );
}

/**
 * The drafts for one piece of content and, when `withJob`, its newest job.
 * Either read may fail alone.
 */
export async function readContentWork(contentId, { withJob = true } = {}) {
  const [jobs, posts] = await Promise.allSettled([
    withJob ? listAgenticJobs() : Promise.resolve([]),
    listSocialPosts(['draft']),
  ]);
  return {
    job: jobs.status === 'fulfilled' ? jobForContent(jobs.value, contentId, CAPTION_TASK) : null,
    drafts: posts.status === 'fulfilled' ? agenticDraftsFor(posts.value, contentId) : [],
    readFailed: jobs.status === 'rejected' || posts.status === 'rejected',
  };
}

const EMPTY_WORK = Object.freeze({ job: null, drafts: [], readFailed: false });

/** The caption engine, read once when Compose opens; `learnAgentic` switches it over. */
export function useCaptionEngine() {
  const [engine, setEngine] = useState(null);
  useEffect(() => {
    let live = true;
    readCaptionEngine().then((read) => live && setEngine(read));
    return () => {
      live = false;
    };
  }, []);
  const learnAgentic = useCallback(() => setEngine('agentic'), []);
  return { engine, learnAgentic };
}

const pageHidden = () => typeof document !== 'undefined' && document.hidden === true;

/** True while the browser tab is shown. */
function usePageVisible() {
  const [visible, setVisible] = useState(() => !pageHidden());
  useEffect(() => {
    const onChange = () => setVisible(!pageHidden());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

/**
 * Calls `tick` every POLL_MS while `on` is true and the tab is shown. A poll
 * paused by a hidden tab reads once as soon as the tab is shown again.
 */
function usePoll(on, tick) {
  const visible = usePageVisible();
  const pausedWhileHidden = useRef(false);
  useEffect(() => {
    if (!on) return undefined;
    if (!visible) {
      pausedWhileHidden.current = true;
      return undefined;
    }
    if (pausedWhileHidden.current) {
      pausedWhileHidden.current = false;
      tick();
    }
    const timer = setInterval(tick, POLL_MS);
    return () => clearInterval(timer);
  }, [on, visible, tick]);
}

/** One more read that saw the job succeeded but not its draft, or back to 0. */
const nextWaits = (read, waits) =>
  read.job?.status === 'succeeded' && !draftArrivedFor(read.job, read.drafts) ? waits + 1 : 0;

/**
 * The drafts (and, under Agentic AI, the job) for one piece of content; only
 * the newest read is kept. Changing `version` reads again (Compose bumps it
 * after it removed a draft).
 */
export function useContentWork(contentId, engine, version = 0) {
  const [work, setWork] = useState(EMPTY_WORK);
  const [waits, setWaits] = useState(0);
  const generation = useRef(0);
  const agentic = engine === 'agentic';

  const refreshWork = useCallback(async () => {
    const mine = ++generation.current;
    const read = contentId ? await readContentWork(contentId, { withJob: agentic }) : EMPTY_WORK;
    if (mine !== generation.current) return;
    setWork(read);
    setWaits((prev) => nextWaits(read, prev));
  }, [contentId, agentic]);

  useEffect(() => {
    queueMicrotask(refreshWork);
    return () => {
      generation.current += 1;
    };
  }, [refreshWork, version]);

  usePoll(agentic && keepReadingJob(work.job, work.drafts, waits), refreshWork);
  return { ...work, refreshWork };
}

export default useCaptionEngine;
