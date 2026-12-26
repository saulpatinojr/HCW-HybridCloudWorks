/**
 * One article's audio, as the admin works on it (ADR 0056).
 *
 *   GET    cms/article-audio/{contentId}         where it stands and what a reading costs
 *   job    make-article-audio { contentId }      make a new take
 *   POST   cms/article-audio/{contentId}/live    put the newest take live
 *   DELETE cms/article-audio/{contentId}         remove the audio
 *
 * One action at a time, and a run started elsewhere is followed until it ends
 * (useMadeRecord).
 */
import { useCallback } from 'react';
import { useMadeRecord } from '@/components/admin/shared/useMadeRecord';
import { getJSON, sendJSON } from '@/lib/api';
import { runJob } from '@/lib/jobs';
import { isMissingRoute } from '@/lib/serverRoute';

export const articleAudioRoute = (contentId) =>
  `cms/article-audio/${encodeURIComponent(contentId)}`;
export const takeRoute = (contentId, takeId) => `${articleAudioRoute(contentId)}/takes/${takeId}`;

const POLL_MS = 15_000;
/** The job stops itself at 15 minutes. */
const MAX_WAIT_MS = 17 * 60 * 1000;

async function makeAudio(contentId, signal) {
  const job = await runJob('make-article-audio', { contentId }, { signal, maxWaitMs: MAX_WAIT_MS });
  if (job.status !== 'succeeded') throw new Error(job.error || 'The audio was not made.');
}

const readFailure = (err) =>
  isMissingRoute(err)
    ? 'Article audio can be made once the server update is in.'
    : err?.message || 'The audio could not be read.';

const ACTIONS = {
  make: makeAudio,
  live: async (contentId, _signal, takeId) => {
    await sendJSON(`${articleAudioRoute(contentId)}/live`, 'POST', { takeId });
  },
  remove: async (contentId) => {
    await sendJSON(articleAudioRoute(contentId), 'DELETE');
  },
};

export function useArticleAudio(contentId) {
  const read = useCallback(() => getJSON(articleAudioRoute(contentId)), [contentId]);
  const { record, readError, error, busy, act, load } = useMadeRecord({ read, pollMs: POLL_MS });
  return {
    status: record,
    error: error ?? (readError ? readFailure(readError) : null),
    busy,
    act: (name, takeId) => act(name, (signal) => ACTIONS[name](contentId, signal, takeId)),
    reload: load,
  };
}
