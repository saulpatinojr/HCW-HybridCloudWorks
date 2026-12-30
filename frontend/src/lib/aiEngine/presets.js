/**
 * AI engine — presets for the AI choices, and undo. The server routes are in
 * functions/src/lib/admin-integrations/ai-presets.js.
 *
 * A preview writes nothing. An apply and a restore are one save of the same
 * document the Tasks tab saves, and take the `updatedAt` the preview
 * answered, so what is stored is what was previewed (a 409 otherwise).
 *
 * These routes are newer than the Tasks tab's. A server that does not have
 * them yet answers 404 (or 405) with no sentence of its own; the page asks
 * `isMissingRoute` and then says so, and everything else keeps working.
 */
import { getJSON, sendJSON } from '@/lib/api';

const PRESETS = 'cms/ai-routing/presets';
const HISTORY = 'cms/ai-routing/history';
const at = (base, id, action) => `${base}/${encodeURIComponent(id)}/${action}`;

/** True when an error means the server does not have these routes yet. */
export const isMissingRoute = (error) => [404, 405].includes(error?.status);

/** The presets and the earlier versions, by name, and the date of the choices in force. */
export async function listAiPresets() {
  const res = await getJSON(PRESETS);
  return {
    presets: Array.isArray(res?.presets) ? res.presets : [],
    history: Array.isArray(res?.history) ? res.history : [],
    updatedAt: res?.updatedAt ?? null,
  };
}

/** Keep the choices in force under a name. Returns the new preset's listing. */
export async function saveAiPreset(name) {
  const res = await sendJSON(PRESETS, 'POST', { name });
  return res?.preset || null;
}

/** Delete a saved preset. A built-in one is refused by the server. */
export async function deleteAiPreset(id) {
  await sendJSON(`${PRESETS}/${encodeURIComponent(id)}`, 'DELETE');
}

/** What a preset (`presets`) or an earlier version (`history`) would change. Writes nothing. */
export async function previewAiChange(source, id) {
  return sendJSON(at(source === 'history' ? HISTORY : PRESETS, id, 'preview'), 'POST', {});
}

/** Apply a preset, or put an earlier version back, against the date its preview answered. */
export async function storeAiChange(source, id, updatedAt) {
  const [base, action] = source === 'history' ? [HISTORY, 'restore'] : [PRESETS, 'apply'];
  return sendJSON(at(base, id, action), 'POST', { updatedAt });
}
