/**
 * brain-capture/note-writer.js — an admitted capture as a private Second
 * Brain note (#2476, Part A, slice one, step 3).
 *
 * Notes are written only through the brain's own repository
 * (brain/repository.js `commit`), the same path a note typed on the Second
 * Brain page takes, so sync, search, the map and Obsidian see it unchanged.
 * Then the search entry is written, as the Bee voice notes do; a failed
 * search write is repaired by the daily rebuild.
 *
 * Every note carries its provenance in `properties.capture`: the inlet, the
 * kind, when it was captured, whose words the text is, the rules' decision,
 * the tags and the words that led to them, and the receipt of every capture
 * that went into it. AI-written text says so at the top of the note, so it
 * is never read as the owner's own words.
 *
 * The receipt list is also what makes a write safe to repeat: a capture
 * whose receipt is already on the note is not added again, and each save's
 * mutation id is made from the note, its version and the receipt, so a
 * retried job saves once.
 */
import { BrainError, MAX_BODY, digest, validateRecord } from '../brain/model.js';
import { titleOf } from '../bee/notes.js';

/** Receipts kept on one note; past this only the count grows. */
export const MAX_RECEIPTS_ON_NOTE = 100;

/** Saves tried when the note changes between the read and the save. */
const SAVE_ATTEMPTS = 4;

export const AUTHORSHIP_LABELS = Object.freeze({
  'owner-words': "The owner's own words.",
  'lightly-cleaned': "The owner's words, lightly cleaned.",
  'ai-written': 'AI-written: not the owner\'s own words.',
});

const KIND_TITLES = Object.freeze({ idea: 'Idea', 'saved-url': 'Saved link', note: 'Note' });

const day = (iso) => String(iso || '').slice(0, 10);

/** A note has no room for one more capture: the router holds it for the owner instead. */
export class NoteFullError extends Error {
  constructor() {
    super('The note has no room for another capture.');
    this.code = 'NOTE_FULL';
  }
}

/**
 * The time a capture's save is stamped with: when it was received, so a
 * retried job builds the same record and the repository answers it as a
 * replay of the save already made.
 */
const stampOf = (candidate, now) => candidate.receivedAt || now().toISOString();

/** Text cut to what a note may hold, at a whole character. */
const fitted = (text, room = MAX_BODY) =>
  Buffer.byteLength(text) <= room ? text : `${Buffer.from(text).subarray(0, Math.max(room - 64, 0)).toString('utf8').replace(/�+$/, '')}\n\n(Cut here: a note holds at most 128 KB.)`;

const aiBanner = (candidate) => (candidate.authorship === 'ai-written' ? '> AI-written capture: not the owner\'s own words.\n\n' : '');

const provenanceOf = (candidate, reading, at) => ({
  inlet: candidate.inlet,
  kind: candidate.kind,
  capturedAt: candidate.capturedAt,
  admittedAt: at,
  authorship: candidate.authorship,
  authorshipLabel: AUTHORSHIP_LABELS[candidate.authorship] || null,
  decision: reading.reason,
  rules: reading.version,
  tags: reading.tags,
  why: reading.why,
  receipts: [candidate.receiptId],
  captures: 1,
});

/** The record for a new note made from one capture. */
export function captureNoteRecord(noteId, candidate, reading, { at }) {
  return {
    id: noteId,
    type: 'note',
    title: titleOf(candidate.text, '') || KIND_TITLES[candidate.kind] || 'Capture',
    body: fitted(`${aiBanner(candidate)}${candidate.text}`),
    tags: ['capture', ...reading.tags],
    links: [],
    collections: [],
    urls: candidate.url ? [candidate.url] : [],
    properties: { source: 'Capture', capture: provenanceOf(candidate, reading, at) },
    archived: false,
    inbox: true,
  };
}

/**
 * The same note with one more capture added under a dated heading, or a
 * "seen again" line when the words are the same. Throws NoteFullError when
 * the note cannot take it whole: a capture is never cut away silently.
 */
export function appendedRecord(note, candidate, { sameText, at }) {
  const capture = note.properties?.capture || {};
  const receipts = Array.isArray(capture.receipts) ? capture.receipts : [];
  const addition = sameText
    ? `\n\n- Seen again ${day(candidate.capturedAt)} (${candidate.kind}, ${candidate.inlet}).`
    : `\n\n## Added ${day(candidate.capturedAt)}\n\n${aiBanner(candidate)}${candidate.text}`;
  if (Buffer.byteLength(`${note.body}${addition}`) > MAX_BODY) throw new NoteFullError();
  const urls = candidate.url && !note.urls?.includes(candidate.url) && (note.urls?.length || 0) < 30 ? [...(note.urls || []), candidate.url] : note.urls || [];
  return {
    id: note.id,
    type: note.type,
    title: note.title,
    body: `${note.body}${addition}`,
    tags: note.tags || [],
    links: note.links || [],
    collections: note.collections || [],
    urls,
    properties: {
      ...(note.properties || {}),
      capture: {
        ...capture,
        lastCapturedAt: candidate.capturedAt,
        updatedAt: at,
        receipts: [...receipts, candidate.receiptId].slice(-MAX_RECEIPTS_ON_NOTE),
        captures: (Number(capture.captures) || receipts.length) + 1,
        ...(candidate.authorship === 'ai-written' && { containsAiWritten: true }),
      },
    },
    archived: note.archived === true,
    inbox: note.inbox !== false,
  };
}

const alreadyHas = (note, candidate) => (note.properties?.capture?.receipts || []).includes(candidate.receiptId);

const mutationIdFor = (noteId, version, receiptId) => `capture_${digest(`${noteId}/${version}/${receiptId}`).slice(0, 48)}`;

async function save({ repo, sources }, record, version, receiptId) {
  const saved = await repo.commit(validateRecord(record), { version, mutationId: mutationIdFor(record.id, version, receiptId) });
  try {
    await sources.indexItem(saved);
  } catch {
    // The daily rebuild of the search index repairs it.
  }
  return saved;
}

/** The brain repository's own answer that the note changed, or that another save holds it: read again and retry. */
const isVersionConflict = (error) => error instanceof BrainError && ['CONFLICT', 'BUSY'].includes(error.code);

/**
 * Add a capture to a note, re-reading the note when it changed under the
 * save (the owner may be editing it). A capture already on the note is not
 * added twice.
 */
export async function appendCapture(deps, note, candidate, { sameText, now = () => new Date() }) {
  let current = note;
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
    if (!current || alreadyHas(current, candidate)) return current;
    try {
      return await save(deps, appendedRecord(current, candidate, { sameText, at: stampOf(candidate, now) }), current.version, candidate.receiptId);
    } catch (error) {
      if (!isVersionConflict(error)) throw error;
      current = await deps.repo.read(note.id);
    }
  }
  throw new Error('appendCapture: the note kept changing');
}

/** Write a new note for an admitted capture; if one appeared at the same id meanwhile, add to it. */
export async function admitCapture(deps, noteId, candidate, reading, { now = () => new Date() }) {
  const existing = await deps.repo.read(noteId);
  if (existing) return appendCapture(deps, existing, candidate, { sameText: false, now });
  try {
    return await save(deps, captureNoteRecord(noteId, candidate, reading, { at: stampOf(candidate, now) }), 0, candidate.receiptId);
  } catch (error) {
    if (!isVersionConflict(error)) throw error;
    return appendCapture(deps, await deps.repo.read(noteId), candidate, { sameText: false, now });
  }
}
