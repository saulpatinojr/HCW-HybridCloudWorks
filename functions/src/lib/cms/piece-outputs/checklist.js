/**
 * checklist.js: what a finished piece usually has, and which of it this one
 * still lacks. ADVICE ONLY. The publish step has its own checks
 * (content-quality.js, image-readiness.js) and reads nothing here.
 *
 * Each line is `{ id, state }`: `done`, `missing`, or `unknown` when the place
 * that would say could not be read. A line that cannot apply yet is left out:
 * a topic only decides the web address, which is fixed when a piece is first
 * published, and audio, a post and a newsletter need a page that is live.
 */
import { audioRecord } from '../../article-audio/model.js';
import { isReadableKind } from '../../article-audio/spoken-text.js';
import { isPublicDocument } from '../../public-read-rules.js';
import { isArticleTopic } from '../article-topics.js';
import { buildImageReadinessReport } from '../image-readiness.js';
import { pieceAddress } from '../piece-address.js';

const line = (id, done) => ({ id, state: done ? 'done' : 'missing' });

/** An attempt that came to nothing does not count. */
const CAME_TO_NOTHING = new Set(['failed', 'rejected']);

/** Whether a place holds something for the piece, from what was read. */
function madeLine(id, outputs) {
  const source = outputs.find((entry) => entry.id === id);
  if (!source?.read) return { id, state: 'unknown' };
  return line(
    id,
    source.rows.some((row) => !CAME_TO_NOTHING.has(row.status))
  );
}

const beforeLive = (piece) => [line('topic', isArticleTopic(piece.topic))];

const onceLive = (piece, outputs) => [
  line('address', pieceAddress(piece)),
  ...(isReadableKind(piece) ? [line('audio', audioRecord(piece).live)] : []),
  madeLine('social', outputs),
  madeLine('newsletter', outputs),
];

/**
 * @param {object} piece the stored record
 * @param {Array<{ id: string, read: boolean, rows?: object[] }>} outputs from readOutputs
 * @returns {Array<{ id: string, state: 'done'|'missing'|'unknown' }>}
 */
export function packagingChecklist(piece, outputs) {
  return [
    line('summary', piece.Summary || piece.summary),
    line('cover', buildImageReadinessReport(piece).heroImageUrl),
    ...(isPublicDocument(piece) ? onceLive(piece, outputs) : beforeLive(piece)),
  ];
}
