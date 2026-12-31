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
 * that went into it. AI-written text says so at the top of the note, every
 * capture added later says whose words it is, and a note with any AI-written
 * text in it is marked `containsAiWritten`, so that text is never read as the
 * owner's own words (content/draft-writer/notes.js refuses such a note).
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

/** Links kept in a note's own list; past this an address goes in the text. */
const MAX_LINKS_ON_NOTE = 30;

/** Saves tried when the note changes between the read and the save. */
const SAVE_ATTEMPTS = 4;

export const AUTHORSHIP_LABELS = Object.freeze({
  'owner-words': "The owner's own words.",
  'lightly-cleaned': "The owner's words, lightly cleaned.",
  'ai-written': 'AI-written: not the owner\'s own words.',
});

const KIND_TITLES = Object.freeze({ idea: 'Idea', 'saved-url': 'Saved link', note: 'Note' });

const day = (iso) => String(iso || '').slice(0, 10);

/** A note that takes no more captures, full or archived: the router holds the capture for the owner instead. */
export class NoteClosedError extends Error {
  constructor() {
    super('The note takes no more captures.');
    this.code = 'NOTE_CLOSED';
  }
}

/** The note went away or kept changing under the save. Nothing was added; trying again later may work. */
export class NoteBusyError extends Error {
  constructor(message) {
    super(message);
    this.code = 'NOTE_BUSY';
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

const isAiWritten = (candidate) => candidate.authorship === 'ai-written';

const aiBanner = (candidate) => (isAiWritten(candidate) ? '> AI-written capture: not the owner\'s own words.\n\n' : '');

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
  ...(isAiWritten(candidate) && { containsAiWritten: true }),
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

/** What one more capture adds to the text: a dated part that says whose words it is, or a "seen again" line for the same words. */
function additionTo(candidate, { sameText, url }) {
  const seen = day(candidate.capturedAt);
  // The list of links on the note is full, so the address goes in the text.
  const link = url ? `\n\n${url}` : '';
  if (sameText) return `\n\n- Seen again ${seen} (${candidate.kind}, ${candidate.inlet}).${link}`;
  const whose = AUTHORSHIP_LABELS[candidate.authorship];
  return `\n\n## Added ${seen}\n\n${whose ? `> ${whose}\n\n` : ''}${candidate.text}${link}`;
}

/** The note's links with this capture's address, and the address itself when there is no room for it. */
function linksWith(note, candidate) {
  const urls = note.urls || [];
  if (!candidate.url || urls.includes(candidate.url)) return { urls, left: null };
  return urls.length < MAX_LINKS_ON_NOTE ? { urls: [...urls, candidate.url], left: null } : { urls, left: candidate.url };
}

/**
 * The same note with one more capture added. Throws NoteClosedError when it
 * is archived or cannot take the capture whole: a capture is never cut away
 * silently.
 */
export function appendedRecord(note, candidate, { sameText, at }) {
  const capture = note.properties?.capture || {};
  const receipts = Array.isArray(capture.receipts) ? capture.receipts : [];
  const { urls, left } = linksWith(note, candidate);
  const addition = additionTo(candidate, { sameText, url: left });
  if (note.archived || Buffer.byteLength(`${note.body}${addition}`) > MAX_BODY) throw new NoteClosedError();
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
        ...(isAiWritten(candidate) && { containsAiWritten: true }),
      },
    },
    archived: false,
    inbox: note.inbox !== false,
  };
}

/** True when this capture is on the note already. */
export const hasReceipt = (note, candidate) => (note.properties?.capture?.receipts || []).includes(candidate.receiptId);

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
 * added twice. A note erased meanwhile ends the try, and the job's next try
 * decides again.
 */
export async function appendCapture(deps, note, candidate, { sameText, now = () => new Date() }) {
  let current = note;
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
    if (!current) throw new NoteBusyError('appendCapture: the note was erased');
    if (hasReceipt(current, candidate)) return current;
    try {
      return await save(deps, appendedRecord(current, candidate, { sameText, at: stampOf(candidate, now) }), current.version, candidate.receiptId);
    } catch (error) {
      if (!isVersionConflict(error)) throw error;
      current = await deps.repo.read(note.id);
    }
  }
  throw new NoteBusyError('appendCapture: the note kept changing');
}

/** Write a capture's own new note, or answer it when it is there. Null when another capture has that id. */
export async function createCaptureNote(deps, noteId, candidate, reading, { now = () => new Date() }) {
  const its = (note) => (note && hasReceipt(note, candidate) ? note : null);
  const existing = await deps.repo.read(noteId);
  if (existing) return its(existing);
  try {
    return await save(deps, captureNoteRecord(noteId, candidate, reading, { at: stampOf(candidate, now) }), 0, candidate.receiptId);
  } catch (error) {
    if (!isVersionConflict(error)) throw error;
    return its(await deps.repo.read(noteId));
  }
}

/** Write a new note for an admitted capture; if another one is at the same id, add to it. */
export async function admitCapture(deps, noteId, candidate, reading, { now = () => new Date() }) {
  const own = await createCaptureNote(deps, noteId, candidate, reading, { now });
  return own || appendCapture(deps, await deps.repo.read(noteId), candidate, { sameText: false, now });
}
