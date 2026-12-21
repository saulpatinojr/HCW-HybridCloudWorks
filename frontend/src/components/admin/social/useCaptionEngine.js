/**
 * useCaptionEngine — which AI writes the Social Hub's captions, and what the
 * local model (Agentic AI, ADR 0052) has done for one piece of content.
 *
 * Cloud AI answers at once. Agentic AI runs on the owner's own computer, so a
 * caption under it is a queued job, and its answer arrives later as a draft
 * post. This hook reads the engine once, then, under Agentic AI, the job and
 * the drafts for the chosen content, and reads them again every 30 seconds
 * while a job is still waiting or running.
 *
 * Against a server older than Agentic AI the status route is missing; the
 * engine is then Cloud AI, which is all that server can do. When the engine
 * cannot be read for another reason it stays unknown (null): the page offers
 * the cloud button, and if the server answers that Agentic AI is chosen,
 * `learnAgentic` switches the page over.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isServerTooOld, listAgenticJobs, readAgenticStatus } from '@/lib/agenticApi';
import { engineOf, isFinishedJob, jobForContent } from '@/lib/agenticView';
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

/** The job and drafts for one piece of content. Either read may fail alone. */
export async function readContentWork(contentId) {
  const [jobs, posts] = await Promise.allSettled([listAgenticJobs(), listSocialPosts(['draft'])]);
  return {
    job: jobs.status === 'fulfilled' ? jobForContent(jobs.value, contentId, CAPTION_TASK) : null,
    drafts: posts.status === 'fulfilled' ? agenticDraftsFor(posts.value, contentId) : [],
    readFailed: jobs.status === 'rejected' || posts.status === 'rejected',
  };
}

const EMPTY_WORK = Object.freeze({ job: null, drafts: [], readFailed: false });

/** The engine, read once when Compose opens. */
function useEngineRead() {
  const [engine, setEngine] = useState(null);
  useEffect(() => {
    let live = true;
    readCaptionEngine().then((read) => live && setEngine(read));
    return () => {
      live = false;
    };
  }, []);
  return [engine, setEngine];
}

/** Calls `tick` every POLL_MS while `on` is true. */
function usePoll(on, tick) {
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(tick, POLL_MS);
    return () => clearInterval(timer);
  }, [on, tick]);
}

/** The job and drafts for one piece of content, read while `on` is true; only the newest read is kept. */
function useContentWork(on, contentId) {
  const [work, setWork] = useState(EMPTY_WORK);
  const generation = useRef(0);

  const refreshWork = useCallback(async () => {
    const mine = ++generation.current;
    const read = contentId ? await readContentWork(contentId) : EMPTY_WORK;
    if (mine === generation.current) setWork(read);
  }, [contentId]);

  useEffect(() => {
    if (!on) return undefined;
    queueMicrotask(refreshWork);
    return () => {
      generation.current += 1;
    };
  }, [on, refreshWork]);

  usePoll(on && Boolean(work.job) && !isFinishedJob(work.job), refreshWork);
  return { ...work, refreshWork };
}

export default function useCaptionEngine(contentId) {
  const [engine, setEngine] = useEngineRead();
  const work = useContentWork(engine === 'agentic', contentId);
  const learnAgentic = useCallback(() => setEngine('agentic'), [setEngine]);
  return { engine, ...work, learnAgentic };
}
