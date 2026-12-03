/**
 * Why a gallery delete is refused until it is confirmed, in words for a
 * person (gallery-images.js answers it with the 409). Pages lose the image on
 * a confirmed delete; an older record (legacy-blogs.js) and a record another
 * screen stored the picture in (picked-image-stores.js) are not changed and
 * keep the file, so the sentence names them by kind and says so. No API
 * field and no record id is in it.
 */
import { REFERENCE_LIMIT } from './usage.js';

const KEEP_ENDING = 'Confirm the delete to remove it from the gallery; the file will be kept.';

/** The kinds that keep the file, by their labels, older record last. */
const keptNames = (olderRecord, otherUses) => [
  ...otherUses.map((use) => use.title),
  ...(olderRecord ? ['An older record'] : []),
];

/** "A book cover", "A book cover and a newsletter", "A, b and c". */
function listed(names) {
  const words = names.map((name, i) => (i === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)));
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** "<kinds> <still|also> use(s)", or '' when nothing but pages uses the image. */
function keptBy(olderRecord, otherUses, adverb) {
  const names = keptNames(olderRecord, otherUses);
  if (names.length === 0) return '';
  return `${listed(names)} ${adverb} ${names.length === 1 ? 'uses' : 'use'}`;
}

/**
 * @param {{ pageCount: number, olderRecord: boolean, otherUses?: object[], more: boolean }} usage
 */
export function inUseSentence({ pageCount, olderRecord, otherUses = [], more }) {
  if (pageCount === 0) return `${keptBy(olderRecord, otherUses, 'still')} this image. ${KEEP_ENDING}`;
  const counted = pageCount === 1 ? '1 page' : `${pageCount} pages`;
  const pages = more ? `more than ${REFERENCE_LIMIT} pages` : counted;
  const those = pageCount === 1 ? 'that page' : 'those pages';
  const also = keptBy(olderRecord, otherUses, 'also');
  const kept = also ? ` ${also} it, so the file will be kept.` : '';
  return `This image is still shown on ${pages}. Confirm the delete to take it off ${those} first.${kept}`;
}
