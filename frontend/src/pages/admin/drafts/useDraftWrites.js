/**
 * The Drafts page's writes: Save, Send to In Review, Back to Drafts and
 * Delete. Each carries the etag of the version on screen. A 412 (code
 * CONFLICT: another tab or device saved first) keeps the owner's text and
 * raises the conflict banner; any other refusal is shown as the API worded
 * it. Nothing here retries a write.
 */
import { useCallback, useState } from 'react';
import { postJSON, sendJSON } from '@/lib/api';
import {
  DRAFTS_ROUTE,
  WRITE_ANSWER_INCOMPLETE,
  answeredDraft,
  deleteRefusalMessage,
  draftRoute,
  toPayload,
} from './draftForm';

const isConflict = (err) => err?.status === 412 || err?.code === 'CONFLICT';

const WRITER_TOASTS = Object.freeze({
  accept: {
    title: 'New version in the draft',
    description: 'It is saved. Your earlier version is kept.',
  },
  dismiss: { title: 'Suggestion discarded', description: 'Your draft was not changed.' },
  restore: {
    title: 'Earlier version is back',
    description: 'The one it replaced is kept, so you can swap again.',
  },
});

/**
 * @param {{
 *   editor: ReturnType<typeof import('./useOpenDraft').useOpenDraft>,
 *   list: ReturnType<typeof import('./useDraftList').useDraftList>,
 *   toast: (message: object) => void,
 * }} deps
 */
export function useDraftWrites({ editor, list, toast }) {
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [conflict, setConflict] = useState(null);
  // The draft whose text the writer's version is replacing now.
  const [replacing, setReplacing] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { current, form } = editor;

  const clearErrors = useCallback(() => {
    setActionError(null);
    setConflict(null);
  }, []);

  /** One write; `onDone` receives the API's answer. */
  const runWrite = async (name, write, onDone, draft = current) => {
    const stillHere = editor.holdPlace();
    const title = draft?.fields?.title || draft?.title || 'Another draft';
    setBusy(name);
    setActionError(null);
    try {
      const result = await write();
      setConflict(null);
      onDone(result);
    } catch (err) {
      const words = err.message || 'Something went wrong; nothing was changed.';
      // The banner's Reload would drop the typing in the draft that is open now.
      if (!stillHere()) toast({ title: `${title}: not changed`, description: words });
      else if (isConflict(err)) setConflict(words);
      else setActionError(words);
    } finally {
      setBusy(null);
    }
  };

  /** A write that answers `{ draft }`: show it as saved and put it in the list. */
  const showAnswer = (message) => {
    const stillHere = editor.holdPlace();
    return (result) => {
      const draft = answeredDraft(result);
      if (!draft) {
        setActionError(WRITE_ANSWER_INCOMPLETE);
        return;
      }
      // Another draft may be open by now, with typing in it.
      if (stillHere()) editor.show(draft);
      list.upsert(draft);
      if (message) toast(message);
    };
  };

  const save = () => {
    const fields = toPayload(form);
    if (!fields.title) {
      setActionError('Give the draft a title before saving it.');
      return;
    }
    const write = current.id
      ? () => sendJSON(draftRoute(current.id), 'PUT', { fields, etag: current.etag })
      : () => postJSON(DRAFTS_ROUTE, { fields });
    runWrite('save', write, showAnswer());
  };

  /**
   * Send the draft to In Review under its ETag; the answer says where it went
   * and that nothing was published.
   */
  const sendToReview = () =>
    runWrite(
      'send',
      () => postJSON(`${draftRoute(current.id)}/send-to-review`, { etag: current.etag }),
      showAnswer({
        title: 'Sent to In Review',
        description: 'It is on the Review Queue under In Review. Nothing was published.',
      })
    );

  /** From the editor or from a list row, which carries its own etag. */
  const backToDrafts = (target) =>
    runWrite(
      'back',
      () => postJSON(`${draftRoute(target.id)}/back-to-drafts`, { etag: target.etag }),
      showAnswer({ title: 'Back in Drafts', description: 'It is editable here again.' }),
      target
    );

  /** Use, discard or swap back a version from the AI writer (ADR 0053). */
  const writerAction = async (action) => {
    // The answer replaces the text on screen, so nothing may be typed there meanwhile.
    setReplacing(current.id);
    await runWrite(
      'writer',
      () => postJSON(`${draftRoute(current.id)}/writer`, { etag: current.etag, action }),
      showAnswer(WRITER_TOASTS[action])
    );
    setReplacing(null);
  };

  /** Delete asks first; a live or past-review article is refused here, as the API would. */
  const askDelete = () => {
    const refusal = deleteRefusalMessage(current);
    if (refusal) setActionError(refusal);
    else setConfirmingDelete(true);
  };

  const confirmDelete = () => {
    setConfirmingDelete(false);
    const { id, etag } = current;
    // Never saved: nothing on the server to delete.
    if (!id) {
      editor.close();
      return;
    }
    runWrite(
      'delete',
      () => sendJSON(draftRoute(id), 'DELETE', { etag }),
      (result) => {
        list.remove(id);
        editor.close();
        toast({
          title: 'Deleted',
          description:
            result?.stage === 'in_review'
              ? 'The draft and its In Review item are gone.'
              : 'The draft is gone.',
        });
      }
    );
  };

  return {
    busy,
    replacing,
    actionError,
    conflict,
    confirmingDelete,
    clearErrors,
    save,
    sendToReview,
    backToDrafts,
    writerAction,
    askDelete,
    confirmDelete,
    cancelDelete: () => setConfirmingDelete(false),
  };
}
