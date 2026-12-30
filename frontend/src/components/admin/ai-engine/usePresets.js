/**
 * The Presets tab's reads and writes: the two lists, one preview at a time,
 * and the store that follows it.
 *
 * `status` is `loading`, `ready`, `error`, or `unavailable` when the server
 * that is live does not have these routes yet (the website deploys before
 * the server). Then the tab says so in one line and offers nothing that
 * would fail; the Tasks tab is untouched.
 *
 * A preview is kept with the date the server answered it against. Storing
 * sends that date back, so a change made elsewhere in between is refused
 * (409) and the tab reloads and asks for a fresh preview.
 *
 * Three small hooks, composed at the foot: the lists, the open preview, and
 * the writes. The requests themselves are in presetRequests.js.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteAiPreset, saveAiPreset, storeAiChange } from '@/lib/aiEngine/presets';
import { forgetTaskModels } from '@/components/admin/shared/taskModel';
import { LOADING, attempt, readLists, readPreview } from './presetRequests';

/** The presets and the earlier versions; only the latest read counts. */
function usePresetLists() {
  const [state, setState] = useState(LOADING);
  const readId = useRef(0);
  const load = useCallback(async () => {
    const read = ++readId.current;
    const lists = await readLists();
    if (read === readId.current) setState(lists);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { state, load };
}

/** The one preview that is open: `{ source, id, name, status, preview, error }`, or null. */
function usePresetPreview() {
  const [open, setOpen] = useState(null);
  const preview = useCallback(async (source, item) => {
    setOpen({
      source,
      id: item.id,
      name: item.name,
      status: 'loading',
      preview: null,
      error: null,
    });
    const answer = await readPreview(source, item.id);
    // Only for the preview still open: another may have been asked for meanwhile.
    setOpen((now) => (now?.id === item.id ? { ...now, ...answer } : now));
  }, []);
  const close = useCallback(() => setOpen(null), []);
  const closeIf = useCallback((id) => setOpen((now) => (now?.id === id ? null : now)), []);
  return { open, preview, close, closeIf };
}

/**
 * One write at a time: the buttons are held while it is out, the lists are
 * read again after it, and what happened is said in one line. A preview
 * that a change elsewhere made out of date is closed.
 */
function usePresetWrites({ load, close }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const write = useCallback(
    async (work, fallback) => {
      setBusy(true);
      setNotice(null);
      const result = await attempt(work, fallback);
      if (result.elsewhere) close();
      if (result.ok || result.elsewhere) await load();
      setNotice({ tone: result.ok ? 'ok' : 'error', text: result.text });
      setBusy(false);
      return result.ok;
    },
    [load, close]
  );
  return { busy, notice, clearNotice: () => setNotice(null), write };
}

export default function usePresets() {
  const { state, load } = usePresetLists();
  const { open, preview, close, closeIf } = usePresetPreview();
  const { busy, notice, clearNotice, write } = usePresetWrites({ load, close });

  const store = () =>
    write(async () => {
      // The server keeps the earlier version first, and refuses the change
      // (with its own sentence, shown above the list) when it cannot be kept.
      await storeAiChange(open.source, open.id, open.preview.updatedAt);
      // The line beside each feature's AI button asks again after a change.
      forgetTaskModels();
      close();
      return 'Stored. The next AI call uses it. The version it replaced is under Earlier versions.';
    }, 'The change could not be stored.');

  const savePreset = (name) =>
    write(async () => {
      const made = await saveAiPreset(name);
      return `Saved as “${made?.name || name}”.`;
    }, 'The preset could not be saved.');

  const removePreset = (item) =>
    write(async () => {
      await deleteAiPreset(item.id);
      closeIf(item.id);
      return `Deleted “${item.name}”.`;
    }, 'The preset could not be deleted.');

  return {
    state,
    open,
    busy,
    notice,
    reload: load,
    preview: (source, item) => {
      clearNotice();
      return preview(source, item);
    },
    closePreview: close,
    store,
    savePreset,
    removePreset,
  };
}
