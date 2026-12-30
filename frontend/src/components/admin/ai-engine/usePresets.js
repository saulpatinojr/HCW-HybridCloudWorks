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
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteAiPreset,
  isMissingRoute,
  listAiPresets,
  previewAiChange,
  saveAiPreset,
  storeAiChange,
} from '@/lib/aiEngine/presets';
import { forgetTaskModels } from '@/components/admin/shared/taskModel';

const INITIAL = { status: 'loading', presets: [], history: [], error: null };

const sentence = (error, fallback) => error?.message || fallback;

export default function usePresets() {
  const [state, setState] = useState(INITIAL);
  // { source, id, name, status: 'loading'|'ready'|'error', preview, error }
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const readId = useRef(0);

  const load = useCallback(async () => {
    const read = ++readId.current;
    try {
      const lists = await listAiPresets();
      if (read === readId.current) setState({ status: 'ready', ...lists, error: null });
    } catch (error) {
      if (read !== readId.current) return;
      setState({
        ...INITIAL,
        status: isMissingRoute(error) ? 'unavailable' : 'error',
        error: sentence(error, 'The presets could not be read.'),
      });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const preview = useCallback(async (source, item) => {
    setNotice(null);
    setOpen({
      source,
      id: item.id,
      name: item.name,
      status: 'loading',
      preview: null,
      error: null,
    });
    try {
      const answer = await previewAiChange(source, item.id);
      setOpen((now) => (now?.id === item.id ? { ...now, status: 'ready', preview: answer } : now));
    } catch (error) {
      setOpen((now) =>
        now?.id === item.id
          ? { ...now, status: 'error', error: sentence(error, 'The preview could not be read.') }
          : now
      );
    }
  }, []);

  /** One write, with the button held while it is out, and its failure said in a sentence. */
  const write = useCallback(
    async (work, fallback) => {
      setBusy(true);
      setNotice(null);
      try {
        const said = await work();
        await load();
        if (said) setNotice({ tone: 'ok', text: said });
        return true;
      } catch (error) {
        const changed = error?.status === 409;
        if (changed) {
          setOpen(null);
          await load();
        }
        setNotice({
          tone: 'error',
          text: changed
            ? 'The AI choices were changed in another window since this preview. Nothing was stored; preview it again.'
            : sentence(error, fallback),
        });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load]
  );

  const store = useCallback(
    () =>
      write(async () => {
        const answer = await storeAiChange(open.source, open.id, open.preview.updatedAt);
        // The line beside each feature's AI button asks again after a change.
        forgetTaskModels();
        setOpen(null);
        const undo =
          answer?.kept === false
            ? ' The earlier version could not be kept, so this change cannot be undone from here.'
            : ' The version it replaced is under Earlier versions.';
        return `Stored. The next AI call uses it.${undo}`;
      }, 'The change could not be stored.'),
    [open, write]
  );

  const savePreset = useCallback(
    (name) =>
      write(async () => {
        const made = await saveAiPreset(name);
        return `Saved as “${made?.name || name}”.`;
      }, 'The preset could not be saved.'),
    [write]
  );

  const removePreset = useCallback(
    (item) =>
      write(async () => {
        await deleteAiPreset(item.id);
        setOpen((now) => (now?.id === item.id ? null : now));
        return `Deleted “${item.name}”.`;
      }, 'The preset could not be deleted.'),
    [write]
  );

  return {
    state,
    open,
    busy,
    notice,
    reload: load,
    preview,
    closePreview: () => setOpen(null),
    store,
    savePreset,
    removePreset,
  };
}
