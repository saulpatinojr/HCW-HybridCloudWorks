/**
 * notes.js — the Second Brain notes the owner picked, read for the writer.
 *
 * Who may pick a note is decided where the request is made
 * (cms/drafts-writer.js), because the job has no signed-in person. The same
 * two switches are read again here, so turning either off stops a job that was
 * already waiting. A note that is gone or archived is left out.
 */
import { AuthoredError } from '../../http/error-response.js';
import { createBrainRepository } from '../../brain/repository.js';
import { createSourceService } from '../../brain/sources.js';

export class NotesUnavailableError extends AuthoredError {}

/** Whether notes may be given to a model at all. */
export const notesEnabled = (env) =>
  env.BRAIN_ENABLED === 'true' && env.BRAIN_AI_ENABLED === 'true' && Boolean(env.BRAIN_OWNER_OID);

export async function readNotes(noteIds, { store, env }) {
  if (!noteIds?.length) return [];
  if (!notesEnabled(env)) throw new NotesUnavailableError('Second Brain notes are switched off for AI, so the writer did not run. Untick the notes and try again.');
  const sources = createSourceService(createBrainRepository(store, env.BRAIN_OWNER_OID, null));
  const items = await Promise.all(noteIds.map((id) => sources.get(id)));
  return items
    .filter((item) => item && !item.archived && String(item.body || '').trim())
    .map((item) => ({ title: String(item.title || 'Untitled'), body: String(item.body) }));
}
