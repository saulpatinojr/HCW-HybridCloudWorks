/**
 * The article open in the Drafts page's editor: the API view (or a new
 * draft's stand-in), the form, and the form as last saved — the baseline
 * "unsaved changes" is measured against.
 */
import { useCallback, useRef, useState } from 'react';
import { getJSON } from '@/lib/api';
import {
  DRAFT_UNREADABLE,
  EMPTY_FORM,
  NEW_DRAFT_ACTIONS,
  answeredDraft,
  draftRoute,
  fromDraft,
  isDirty,
} from './draftForm';

export const NEW_DRAFT = Object.freeze({ id: null, stage: 'draft', actions: NEW_DRAFT_ACTIONS });

/**
 * @param {(draft: object) => void} onLoaded called with each draft opened from the API
 */
export function useOpenDraft(onLoaded) {
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [baseline, setBaseline] = useState(EMPTY_FORM);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(null);
  // Changes when another draft takes the editor over, and not on a save, even
  // the first one, which gives a new draft its id. It is the editor's key.
  const [sitting, setSitting] = useState(0);

  // Counts what was asked for, so a slow answer never replaces what the owner opened after it.
  const latest = useRef(0);
  // The draft the page is on, or on its way to: `wanted` changes as soon as another is asked for.
  const wanted = useRef(null);
  const shown = useRef(null);

  /** Show an article in the editor as saved: the form and its baseline agree. */
  const show = useCallback((draft, nextForm = fromDraft(draft)) => {
    shown.current = draft?.id ?? null;
    wanted.current = shown.current;
    setCurrent(draft);
    setForm(nextForm);
    setBaseline(nextForm);
    setOpenError(null);
  }, []);

  const open = useCallback(
    async (id) => {
      latest.current += 1;
      const mine = latest.current;
      wanted.current = id;
      setOpening(true);
      try {
        const draft = answeredDraft(await getJSON(draftRoute(id)));
        if (mine !== latest.current) return;
        if (!draft) {
          // What was on screen stays; the list is untouched.
          setOpenError(DRAFT_UNREADABLE);
          return;
        }
        setSitting((count) => count + 1);
        show(draft);
        onLoaded(draft);
      } catch (err) {
        if (mine === latest.current) setOpenError(err.message || 'Failed to open the draft.');
      } finally {
        if (mine === latest.current) {
          wanted.current = shown.current;
          setOpening(false);
        }
      }
    },
    [show, onLoaded]
  );

  const showInstead = useCallback(
    (draft, nextForm = EMPTY_FORM) => {
      latest.current += 1;
      setOpening(false);
      setSitting((count) => count + 1);
      show(draft, nextForm);
    },
    [show]
  );
  const startNew = useCallback(() => showInstead(NEW_DRAFT), [showInstead]);
  const close = useCallback(() => showInstead(null), [showInstead]);
  /** A draft just made elsewhere takes the editor over, whatever was opening. */
  const showNew = useCallback((draft) => showInstead(draft, fromDraft(draft)), [showInstead]);
  const isWanted = useCallback((id) => wanted.current === id, []);
  /**
   * For a write that takes a while: call it when the write starts, and what it
   * returns says whether the page is still where it was, so the answer may be
   * shown. If the owner has gone to another draft, it may not.
   */
  const holdPlace = useCallback(() => {
    const place = latest.current;
    const id = wanted.current;
    return () => place === latest.current || (id !== null && id === wanted.current);
  }, []);
  const change = useCallback((key, value) => setForm((prev) => ({ ...prev, [key]: value })), []);

  return {
    current,
    sitting,
    form,
    opening,
    openError,
    dirty: Boolean(current) && isDirty(form, baseline),
    isNew: Boolean(current) && !current.id,
    show,
    showNew,
    isWanted,
    holdPlace,
    open,
    startNew,
    close,
    change,
  };
}
