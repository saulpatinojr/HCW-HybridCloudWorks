/**
 * bee/save-note.js — a Bee voice note as an Inbox note of the Second Brain
 * (ADR 0058). The collector saves new ones with it, and Keep on the Bee view
 * saves one that a hold word stopped.
 */
import { digest } from '../brain/model.js';
import { mark, ownerDecided } from './marks.js';
import { VOICE, markIdOf, noteIdOf, textHash, voiceNoteRecord } from './notes.js';

/**
 * Save a voice note as an Inbox note, or update the one it made before.
 * Answers 'saved', 'updated' or 'unchanged'. `allowed` is set when the owner
 * pressed Keep on a held one, so a later edit in Bee is not held again.
 */
export async function saveVoiceNote({ repo, sources }, note, { allowed = false } = {}) {
  const noteId = noteIdOf(VOICE, note.id);
  const [current, old] = await Promise.all([repo.read(noteId), repo.read(markIdOf(VOICE, note.id))]);
  // Decided by the owner while Bee was being asked.
  if (ownerDecided(old)) return 'unchanged';
  const hash = textHash(note.text);
  // Without a mark, version 1 is this collector's own save, cut off before the mark was written.
  const ownVersion = old?.savedVersion ?? 1;
  const touched = current && current.version !== ownVersion;
  if (current && (touched || textHash(current.body) === hash)) {
    if (old?.decision !== 'saved')
      await mark(repo, VOICE, note.id, 'saved', { old, noteId, savedVersion: touched ? 0 : current.version, allowed });
    return 'unchanged';
  }
  // Same text over the same version gives the same mutation, so a repeat saves once.
  const saved = await repo.commit(voiceNoteRecord(note), {
    version: current?.version ?? 0,
    mutationId: `bee_${digest(`${noteId}/${current?.version ?? 0}/${hash}`).slice(0, 48)}`,
  });
  try {
    await sources.indexItem(saved);
  } catch {
    // The daily rebuild of the search index repairs it.
  }
  const marked = await mark(repo, VOICE, note.id, 'saved', {
    old,
    noteId,
    savedVersion: saved.version,
    allowed: allowed || old?.allowed === true,
  });
  if (!marked) await yieldToOwner(repo, note.id, noteId);
  return current ? 'updated' : 'saved';
}

/**
 * The owner dismissed or deleted this item between the save and its mark: the
 * owner's word stands, so what was just saved is removed again.
 */
async function yieldToOwner(repo, beeId, noteId) {
  const now = await repo.read(markIdOf(VOICE, beeId));
  if (ownerDecided(now)) await repo.erase(noteId);
}
