/**
 * The Presets tab's requests, each answered as plain data so the hooks that
 * call them hold no branching of their own (usePresets.js).
 */
import { isMissingRoute, listAiPresets, previewAiChange } from '@/lib/aiEngine/presets';

export const LOADING = Object.freeze({ status: 'loading', presets: [], history: [], error: null });

const sentence = (error, fallback) => error?.message || fallback;

/**
 * The two lists, as the tab's state: `ready` with them, `unavailable` when
 * the server that is live does not have these routes yet, or `error` with
 * the server's sentence.
 */
export async function readLists() {
  try {
    return { status: 'ready', ...(await listAiPresets()), error: null };
  } catch (error) {
    const status = isMissingRoute(error) ? 'unavailable' : 'error';
    return { ...LOADING, status, error: sentence(error, 'The presets could not be read.') };
  }
}

/** One preview, as what the panel holds: the answer, or the sentence it failed with. */
export async function readPreview(source, id) {
  try {
    return { status: 'ready', preview: await previewAiChange(source, id) };
  } catch (error) {
    return { status: 'error', error: sentence(error, 'The preview could not be read.') };
  }
}

const CHANGED_ELSEWHERE =
  'The AI choices were changed in another window since this preview. Nothing was stored; preview it again.';

/**
 * One write: `{ ok: true, text }` with what to say, or `{ ok: false, text,
 * elsewhere }`, where `elsewhere` is true when the choices changed in
 * another window (HTTP 409) and the preview is out of date.
 */
export async function attempt(work, fallback) {
  try {
    return { ok: true, text: await work() };
  } catch (error) {
    const elsewhere = error?.status === 409;
    return {
      ok: false,
      elsewhere,
      text: elsewhere ? CHANGED_ELSEWHERE : sentence(error, fallback),
    };
  }
}
