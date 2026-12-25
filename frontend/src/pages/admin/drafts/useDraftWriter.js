/**
 * The AI writer's runs on the Drafts page. A request is stored on the draft
 * (POST cms/drafts/{id}/writer), then the `write-draft` job is queued with the
 * draft's id and polled. The hook belongs to the page, not to the open draft,
 * so a run carries on while the owner looks at another one.
 *
 * While a run is going its draft is locked here: the job writes to the same
 * document, and a save in the middle of it would meet a conflict.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';
import { runJob } from '@/lib/jobs';
import { DRAFTS_ROUTE, EMPTY_FORM, answeredDraft, draftRoute, toPayload } from './draftForm';
import { WRITE_DRAFT_JOB_TYPE, placeholderTitle } from './writerModel';
import { NEW_STORY, useWriterStories, without } from './useWriterStories';

const STILL_GOING =
  'The writer is taking longer than usual. It may still finish; open the draft again in a few minutes.';
const NOT_READY = 'The server cannot do this yet. It needs an update first. Nothing was changed.';

function sentenceFor(error) {
  if (error?.code === 'JOB_WAIT_EXCEEDED') return STILL_GOING;
  // A route the running server does not have answers 404 with no code.
  if ((error?.status === 404 || error?.status === 405) && !error?.code) return NOT_READY;
  return error?.message || 'The writer could not start. Nothing was changed.';
}

/** What a screen reader hears when a run ends. */
const FINISHED = {
  write: 'The writer has finished the article.',
  improve: 'The writer has finished. A better version is waiting to be compared.',
  references: 'The list of pages to choose from is ready.',
};

/**
 * @param {{
 *   editor: ReturnType<typeof import('./useOpenDraft').useOpenDraft>,
 *   list: ReturnType<typeof import('./useDraftList').useDraftList>,
 * }} deps
 */
export function useDraftWriter({ editor, list }) {
  const [runs, setRuns] = useState({});
  const [errors, setErrors] = useState({});
  const { markSent, forget, setStory, ...stories } = useWriterStories(list.drafts);
  // The last thing to announce: `{ id, text }`.
  const [news, setNews] = useState(null);
  const leaving = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);

  const { open, show, showNew, isWanted } = editor;
  const run = useCallback(
    async (draft, request) => {
      const { id } = draft;
      setErrors((prev) => without(prev, id));
      setRuns((prev) => ({ ...prev, [id]: request.mode }));
      setNews({ id, text: 'The writer has started.' });
      const usesStory = request.mode !== 'references';
      const { signal } = leaving.current;
      let problem = null;
      try {
        const asked = answeredDraft(
          await postJSON(`${draftRoute(id)}/writer`, {
            etag: draft.etag,
            action: 'request',
            request,
          })
        );
        if (usesStory) markSent(id);
        if (asked && isWanted(id)) show(asked);
        const job = await runJob(WRITE_DRAFT_JOB_TYPE, { contentId: id }, { signal });
        if (job.status !== 'succeeded') problem = job.error || 'The writer did not finish.';
      } catch (error) {
        if (signal.aborted) return;
        problem = sentenceFor(error);
      }
      if (problem) setErrors((prev) => ({ ...prev, [id]: problem }));
      // The version the job wrote, before the draft can be edited again.
      if (isWanted(id)) await open(id);
      if (signal.aborted) return;
      setRuns((prev) => without(prev, id));
      if (!problem) forget(id, request.mode);
      setNews({ id, text: problem ? '' : FINISHED[request.mode] });
    },
    [open, show, isWanted, markSent, forget]
  );

  /** A new draft from a web link. It throws only when the draft itself could not be saved. */
  const startFromLink = async ({ url, answers, noteIds }) => {
    const fields = toPayload({ ...EMPTY_FORM, title: placeholderTitle(url) });
    const draft = answeredDraft(await postJSON(DRAFTS_ROUTE, { fields }));
    if (!draft) throw new Error('The server answered without the draft. Refresh the list.');
    list.upsert(draft);
    showNew(draft);
    // The story moves to its draft, with the title this page made up for it.
    setStory(NEW_STORY, null);
    setStory(draft.id, { url, answers, noteIds, madeUpTitle: fields.title });
    run(draft, { mode: 'write', url, answers, noteIds, replaceTitle: true });
  };

  return {
    run,
    startFromLink,
    runningOn: (id) => runs[id] || null,
    /** The draft as the editor may treat it: nothing may be changed while the writer works on it, or while its version replaces the text. */
    lock: (draft, replacing) => {
      const working = runs[draft.id] || draft.draftWriter?.status === 'running';
      return working || (draft.id && draft.id === replacing) ? { ...draft, actions: {} } : draft;
    },
    errorOn: (id) => errors[id] || null,
    /** A draft opened again shows its own record, not what went wrong here before. */
    clearError: (id) => setErrors((prev) => without(prev, id)),
    ...stories,
    setStory,
    news,
  };
}
