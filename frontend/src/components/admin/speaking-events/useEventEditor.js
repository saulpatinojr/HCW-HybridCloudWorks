/**
 * The one override editor the Upcoming, Past and Sources tabs share (#573):
 * which row is open, its form, and the save and delete writes. Held by the
 * page, so a form opened on one tab is still open on the next.
 *
 * Race-safety, as #555 hardened the Newsletter hub's writes: an in-flight ref
 * on save (a double click sends one upsert) and one per document on delete (a
 * double click sends one delete). The ref is checked before any await, which a
 * disabled button alone cannot promise — React re-renders after the click.
 *
 * CONFIRMATIONS ARE STATE, NOT A BROWSER DIALOG (ADR 0033 §2). A delete asks
 * first through `pendingDelete`, and closing or opening another row while the
 * form has unsaved edits asks through `pendingDiscard`; the page renders both
 * with ConfirmModal. Before this a click on another row's Enrich silently
 * threw away whatever was typed in the open form.
 *
 * After a write the stored overrides are re-read through their generation
 * guard; `stored.refresh` never throws, so the write's own outcome is what
 * this hook reports.
 *
 * The two writes are module-level functions over the hook's context, the
 * shape useCertifications uses: the hook holds state, the functions hold the
 * exits, and the hook stays inside Qlty's return-count budget.
 *
 * A SAVE NAMES THE VERSION THE FORM OPENED (#2016). The form saves every box,
 * empty ones included, so a save from a form opened before another tab or a
 * Sync stored the talk would replace what they stored. The save therefore
 * sends `ifMatch` (the `_etag` of the record the form was opened on) or
 * `createOnly: true` (the form was opened on a talk that was not stored), and
 * the server refuses with 412 when the talk is no longer that version. The
 * form then stays open with what was typed, the stored talks are read again,
 * and the next save names the version just read, so saving again is the
 * owner's own choice. Both are fields in the body, not a header: a server from
 * before #2016 ignores them and saves as it always did.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';
import {
  EMPTY_FORM,
  buildSpeakingEventPayload,
  formFromManual,
  formFromSessionize,
} from './eventModel';
import { statusCheckFor, statusNoteFor } from './sessionStatus';
import { sessionIsListed } from '@/lib/speakingPage';
import useQuickTalkEdit from './useQuickTalkEdit';
import { autoEventNotice, makeEventForTalk } from './talkEvents';

export const DELETE_CONFIRM = {
  title: 'Delete this talk?',
  description:
    'If Sessionize lists it, it stays, without what you added. A talk you added by hand is gone for good. Your Speaking page changes when you publish.',
};

export const DISCARD_CONFIRM = {
  title: 'Leave without saving?',
  description: 'What you changed in this talk is not saved and will be lost.',
};

export const TALK_CHANGED_NOTICE =
  'This talk was changed or deleted somewhere else since you opened it, so nothing was saved. ' +
  'What you typed is still in the form, and the lists now show the talk as it is stored. ' +
  'Check the form, then save again to keep your version.';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The version a save names: the one the form opened, or, after the server
 * said the talk had changed, the one the stored list holds now (a talk no
 * longer stored is then saved as a new one).
 */
function versionFor(ctx, docId) {
  if (ctx.reread) {
    const etag = ctx.stored?.data?.find?.((fd) => fd._docId === docId)?._etag;
    return etag ? { ifMatch: etag } : { createOnly: true };
  }
  if (ctx.editingId === 'new') return { createOnly: true };
  return ctx.openedVersion ? { ifMatch: ctx.openedVersion } : {};
}

/** Whether visitors see a saved talk once it is published: ticked, and accepted. */
const visitorsGet = (data) => data.display === true && sessionIsListed({ status: data.status });

/** Upsert the open form once; the editor closes when the write lands. */
async function saveEvent(ctx) {
  if (ctx.savingRef.current) return;
  ctx.savingRef.current = true;
  const docId =
    ctx.editingId === 'new' ? `event-${ctx.editingEvent?.id || Date.now()}` : ctx.editingId;
  ctx.setSaving(docId);
  ctx.setError('');
  ctx.setNotice('');
  ctx.setSaved(null);
  try {
    // The form as it was opened goes too: the technologies are sent only
    // when they were changed (lib/technologies.js technologiesChange).
    const data = buildSpeakingEventPayload(ctx.editingEvent, ctx.form, ctx.openedForm);
    await postJSON('upsertSpeakerEvent', { docId, data, merge: true, ...versionFor(ctx, docId) });
    // What the save sent is held against the list as re-read, once (sessionStatus.js).
    ctx.setStatusCheck(statusCheckFor(docId, data.sessions, await ctx.stored.refresh()));
    ctx.setSaved({ shown: visitorsGet(data) });
    ctx.close();
    if (ctx.editingId === 'new' && ctx.isOwner) await makeTalkEvent(ctx, docId);
  } catch (err) {
    if (err?.status === 412) {
      ctx.setError(TALK_CHANGED_NOTICE);
      // The stored list names the newer version only when the read landed; a
      // failed read leaves the list empty, which must not read as "deleted".
      if (await ctx.stored.refresh()) ctx.setReread(true);
    } else {
      ctx.setError(`This was not saved: ${err?.message}`);
    }
  } finally {
    ctx.savingRef.current = false;
    ctx.setSaving(null);
  }
}

/**
 * After the owner saves a NEW talk, its event on the private Events page is
 * made from it (#2228). Best effort: the talk is already saved, so a failure
 * here, or a server without the Events routes yet, only says so in a note.
 */
async function makeTalkEvent(ctx, docId) {
  try {
    ctx.setEventNotice(autoEventNotice(await makeEventForTalk(docId), null));
  } catch (error) {
    ctx.setEventNotice(autoEventNotice(null, error));
  }
}

/** Delete one stored document once; the editor closes if it was open on it. */
async function removeEvent(ctx, docId) {
  if (ctx.deletingRef.current.has(docId)) return;
  ctx.deletingRef.current.add(docId);
  ctx.setDeleting(docId);
  ctx.setError('');
  try {
    await postJSON('deleteSpeakerEvent', { docId });
    await ctx.stored.refresh();
    // Read the editor as it is now, not as it was when Delete was clicked.
    if (ctx.editingIdRef.current === docId) ctx.close();
  } catch (err) {
    ctx.setError(`This was not deleted: ${err?.message}`);
  } finally {
    ctx.deletingRef.current.delete(docId);
    ctx.setDeleting((current) => (current === docId ? null : current));
  }
}

export default function useEventEditor(stored, { isOwner = false } = {}) {
  // One setting changed from a row, without the form (Status, Display).
  const quick = useQuickTalkEdit(stored);
  // editingId: null=closed, 'new'=new override or manual entry, else a stored docId
  // editingEvent: the Sessionize event row being enriched (null for manual entries)
  const [editingId, setEditingIdState] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [openedForm, setOpenedForm] = useState(EMPTY_FORM);
  // The `_etag` of the stored talk the form was opened on (null for a new
  // one), and whether the server has since said it changed (#2016).
  const [openedVersion, setOpenedVersion] = useState(null);
  const [reread, setReread] = useState(false);
  const [saving, setSaving] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const [pendingOpen, setPendingOpen] = useState(null);
  // A session's status that a save sent and the server did not keep. `statusCheck`
  // is what the last save left to check; `notice` is the answer, worked out once.
  const [statusCheck, setStatusCheck] = useState(null);
  const [notice, setNotice] = useState('');
  // What happened to a new talk's event on the Events page (owner only, #2228).
  const [eventNotice, setEventNotice] = useState('');
  // The last save that landed, and whether visitors get that talk; the page says so.
  const [saved, setSaved] = useState(null);
  // Decided on the first render after the save's own re-read, then not again:
  // a change to the talk from somewhere else later must not raise the note.
  // (State adjusted during render, as useGuardedLoad does, not in an effect.)
  if (statusCheck) {
    setStatusCheck(null);
    setNotice(statusNoteFor(statusCheck, stored?.data));
  }
  const editingIdRef = useRef(null);
  const savingRef = useRef(false);
  const deletingRef = useRef(new Set());
  const dirtyRef = useRef(false);

  const dirty = useMemo(
    () => editingId !== null && !same(form, openedForm),
    [editingId, form, openedForm]
  );
  // Mirrored into a ref after render so the open/close handlers read the
  // current answer without the ref being written during render.
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const open = useCallback((id, event, nextForm, version = null) => {
    editingIdRef.current = id;
    // The form being opened (or the closed one) has no edits yet. Said here
    // and not only by the effect below, so an open in the same tick as a
    // save's close is not held for a question about the form just closed.
    dirtyRef.current = false;
    setEditingIdState(id);
    setEditingEvent(event);
    setForm(nextForm);
    setOpenedForm(nextForm);
    setOpenedVersion(version);
    setReread(false);
  }, []);

  const close = useCallback(() => open(null, null, EMPTY_FORM), [open]);

  /** Open now, or ask first when the open form has unsaved edits. */
  const guardedOpen = (id, event, nextForm, version = null) => {
    if (dirtyRef.current) {
      setPendingOpen({ id, event, form: nextForm, version });
      return;
    }
    open(id, event, nextForm, version);
  };

  const openEnrich = (sessionizeEvent) =>
    guardedOpen(
      sessionizeEvent._storedDoc ? sessionizeEvent._storedDoc._docId : 'new',
      sessionizeEvent,
      formFromSessionize(sessionizeEvent),
      sessionizeEvent._storedDoc?._etag || null
    );
  const openManual = () =>
    guardedOpen('new', null, { ...EMPTY_FORM, _manualName: '', _manualDate: '' });
  const openEditManual = (fd) => guardedOpen(fd._docId, null, formFromManual(fd), fd._etag || null);
  /**
   * A new event to propose a talk to, from the Events to apply to tab: status
   * Idea, and not shown on the public site until the owner ticks Show on
   * site (an idea is not an engagement yet).
   */
  const openNewIdea = () =>
    guardedOpen('new', null, {
      ...EMPTY_FORM,
      status: 'idea',
      display: false,
      _manualName: '',
      _manualDate: '',
    });

  const requestClose = () => {
    if (dirtyRef.current) setPendingOpen({ id: null, event: null, form: EMPTY_FORM });
    else close();
  };

  const confirmDiscard = () => {
    const next = pendingOpen;
    setPendingOpen(null);
    if (next) open(next.id, next.event, next.form, next.version);
  };

  // What the writes read and set: the open form as it is on this render, and
  // the refs that guard a second click.
  const ctx = {
    stored,
    editingId,
    editingEvent,
    form,
    openedForm,
    openedVersion,
    reread,
    setReread,
    close,
    savingRef,
    deletingRef,
    editingIdRef,
    setSaving,
    setDeleting,
    setError,
    setStatusCheck,
    setNotice,
    setSaved,
    isOwner,
    setEventNotice,
  };
  const save = () => saveEvent(ctx);
  const remove = (docId) => removeEvent(ctx, docId);

  const requestRemove = (docId) => {
    if (deletingRef.current.has(docId)) return;
    setPendingDelete(docId);
  };

  const confirmRemove = () => {
    const docId = pendingDelete;
    setPendingDelete(null);
    return docId ? remove(docId) : Promise.resolve();
  };

  const cancelConfirm = () => {
    setPendingDelete(null);
    setPendingOpen(null);
  };

  return {
    editingId,
    editingEvent,
    form,
    setForm,
    dirty,
    isOpen: editingId !== null,
    openEnrich,
    openManual,
    openEditManual,
    openNewIdea,
    close,
    requestClose,
    save,
    remove,
    requestRemove,
    confirmRemove,
    confirmDiscard,
    cancelConfirm,
    pendingDelete,
    pendingDiscard: pendingOpen !== null,
    saving,
    deleting,
    error,
    clearError: () => setError(''),
    notice,
    clearNotice: () => setNotice(''),
    saved,
    clearSaved: () => setSaved(null),
    quick,
    isOwner,
    eventNotice,
    clearEventNotice: () => setEventNotice(''),
  };
}
