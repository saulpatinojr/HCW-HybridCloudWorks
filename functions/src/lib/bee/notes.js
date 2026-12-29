/**
 * bee/notes.js — how a Bee item becomes a Second Brain note, and the small
 * records that remember what was decided about it (ADR 0058).
 *
 * A note's id is made from the Bee item's id, so the same item can never
 * become two notes. A mark (`beemark_…`) says what happened to an item:
 * saved, held, kept, dismissed or erased. It holds Bee's id and never any of
 * the words, so a dismissed or erased item leaves no text behind.
 */
import { BEE_NOTE, MAX_BODY, digest } from '../brain/model.js';

export const VOICE = 'voice';
export const TALK = 'talk';

const hashOf = (id) => digest(String(id)).slice(0, 40);
export const noteIdOf = (kind, beeId) => `bee-${kind}-${hashOf(beeId)}`;
export const markIdOf = (kind, beeId) => `beemark_${kind}_${hashOf(beeId)}`;
/** The mark that belongs to a note, from the note's id alone. */
export const markIdOfNote = (noteId) => {
  const [, kind, hash] = BEE_NOTE.exec(noteId) || [];
  return kind ? `beemark_${kind}_${hash}` : null;
};
export const textHash = (value) => digest(value).slice(0, 32);

/** A title from the first sentence, cut at a word. */
export function titleOf(text, fallback) {
  const first = text.split(/(?<=[.!?])\s|\n/)[0].replace(/\s+/g, ' ').trim();
  if (!first) return fallback;
  if (first.length <= 80) return first.replace(/[.,;:]$/, '');
  return `${first.slice(0, 78).replace(/\s+\S*$/, '')}…`;
}

const base = (kind, beeId) => ({
  id: noteIdOf(kind, beeId),
  type: 'note',
  links: [],
  collections: [],
  urls: [],
  archived: false,
  inbox: true,
});

/** Text cut to what a note may hold. */
const fitted = (text) => (Buffer.byteLength(text) <= MAX_BODY ? text : Buffer.from(text).subarray(0, MAX_BODY - 8).toString('utf8').replace(/\uFFFD+$/, ''));

export const voiceNoteRecord = (note) => ({
  ...base(VOICE, note.id),
  title: titleOf(note.text, 'Voice note'),
  body: fitted(note.text),
  tags: ['bee', 'voice-note'],
  properties: { source: 'Bee voice note', ...(note.recordedAt && { recordedAt: note.recordedAt }) },
});

export const conversationRecord = (conversation, { title, body }) => ({
  ...base(TALK, conversation.id),
  title,
  body,
  tags: ['bee', 'conversation'],
  properties: { source: 'Bee conversation', ...(conversation.startedAt && { recordedAt: conversation.startedAt }) },
});

/** The transcript as Markdown, cut to `maxBytes` at a line with a sentence saying so. */
export function transcriptMarkdown(transcript, maxBytes) {
  const cut = '\n\n(The transcript is cut here: a note holds at most 128 KB.)';
  const heading = '\n\n## Transcript\n';
  let out = heading;
  for (const { speaker, text } of transcript) {
    const line = `\n**${speaker}:** ${text.replace(/\s+/g, ' ')}\n`;
    if (Buffer.byteLength(out + line + cut) > maxBytes) return out === heading ? '' : out.trimEnd() + cut;
    out += line;
  }
  return transcript.length ? out.trimEnd() : '';
}
