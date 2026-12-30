/**
 * Starting a Second Brain note from another admin Page, with its title, tags,
 * first line and source already filled in, and handing the saved note's id
 * back to that Page (#2436; design: docs/architecture/cert-tracker.md,
 * section 4).
 *
 * The link is `/admin/second-brain?capture=new`. What fills the note travels
 * beside the address in the router's state, never in it: a study spark is
 * private text, and an address ends up in the browser's history and in logs.
 *
 * NOTHING IS SAVED BY THE LINK. The note opens filled and unsaved; it exists
 * once the owner presses Save note on the Second Brain, under its own rules.
 *
 * HANDING BACK. Once saved, the note's id (the id only, never its text) is
 * written on the spark it came from, and the Second Brain says so beside a
 * link back. A note started from the record as a whole has no spark to keep
 * it on: the note's own source link is how the two stay joined.
 */
import { routeMissing, sentence } from '@/lib/adminWrite';
import { sendJSON } from '@/lib/api';
import { trackerHref } from '@/lib/itemLinks';

/** The `?capture=` value for a note filled from the router's state. Any other value names a piece of content. */
export const CAPTURE_NEW = 'new';

const NOTE_LIMITS = Object.freeze({ title: 300, tag: 60, tags: 30 });

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const list = (value) => (Array.isArray(value) ? value : []);

/** A record's tag on its notes: `cert/EX-100`, or none when it has no exam code. */
const examTag = (examCode) => {
  const code = text(examCode, 40).trim().replace(/\s+/g, '-');
  return code ? [`cert/${code}`] : [];
};

/**
 * The link's `to` and `state` for a note about a Cert tracker record, from
 * one of its study sparks or (with none) from the record as a whole.
 */
export function certCapture(record, spark = null, origin = window.location.origin) {
  return {
    to: `/admin/second-brain?capture=${CAPTURE_NEW}`,
    state: {
      capture: {
        title: `Study note: ${record.name}`,
        tags: [...examTag(record.examCode), ...list(record.study?.domains)],
        firstLine: spark?.text ?? '',
        source: `${origin}${trackerHref(record.id)}`,
        returnTo: { recordId: record.id, sparkId: spark?.id ?? null },
      },
    },
  };
}

/**
 * What the Second Brain reads from the router's state: the note's fields and
 * where its id goes back to. A link opened with no state (typed, or shared)
 * starts an ordinary empty note.
 */
export function readCapture(state) {
  const capture = state?.capture ?? {};
  const line = text(capture.firstLine, 1000).trim();
  const title = text(capture.title, NOTE_LIMITS.title).trim();
  const tags = list(capture.tags)
    .map((tag) => text(tag, NOTE_LIMITS.tag).trim())
    .filter(Boolean);
  const source = text(capture.source, 2000);
  const { recordId, sparkId } = capture.returnTo ?? {};
  return {
    fields: {
      ...(title ? { title } : {}),
      ...(line ? { body: `${line}\n\n` } : {}),
      tags: [...new Set(tags)].slice(0, NOTE_LIMITS.tags),
      urls: /^https?:\/\//.test(source) ? [source] : [],
    },
    returnTo:
      typeof recordId === 'string' && recordId
        ? { recordId, sparkId: typeof sparkId === 'string' ? sparkId : null }
        : null,
  };
}

const enc = encodeURIComponent;

/**
 * Keep a saved note's id on the spark it was started from. Answers '' when it
 * is kept (or there is no spark to keep it on), or a sentence saying why not.
 * The note itself is saved either way.
 */
export async function handBack({ recordId, sparkId }, noteId) {
  if (!sparkId) return '';
  try {
    await sendJSON(`cms/cert-tracker/${enc(recordId)}/sparks/${enc(sparkId)}`, 'PUT', {
      brainNoteRef: noteId,
    });
    return '';
  } catch (error) {
    // A server from before this step has no such verb on the route: 404 or 405 with no code of its own.
    if (routeMissing(error) || (error?.status === 405 && !error?.code)) {
      return 'the server does not have this step yet. It works after the next server deploy.';
    }
    return sentence(error, 'the Cert tracker did not answer.');
  }
}
