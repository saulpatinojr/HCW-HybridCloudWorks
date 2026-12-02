/**
 * The "Add a block" form's rules (#1984). Pure functions, so
 * ManualBlockDialog.jsx only draws.
 *
 * The form is `{ title, url, summary, imageUrl, pick }`. The first four are
 * its boxes. `pick` is the note of the last picked live piece, or null:
 *
 *   contentId, url, label   the piece's id, its address, and its technology
 *                           as the block's label, as the server stores them
 *   wrote                   what that pick wrote in Title and in Summary
 *   note                    the sentence that says what it filled
 *
 * WHAT A PICK FILLS (blockFormWithPickedPiece):
 *
 *   - Link: always the piece's address. Picking a piece means "use this
 *     piece's link".
 *   - Title and Summary: the piece's own, but only into a box that is empty
 *     or still holds exactly what an earlier pick wrote. A pick never
 *     replaces what the owner typed (lib/pickedText.js has the one rule
 *     every form follows). A piece with no title of its own arrives named
 *     "Article <id>" (the server's stand-in); that is never written. A row
 *     with no summary (the piece has none, or the server is older than the
 *     field) writes none.
 *   - The piece's id (`contentId`) and its label have no box. They go with
 *     the block only while Link is still the picked piece's address
 *     (pickStillHolds). Change the link and the block is the owner's own,
 *     with neither.
 *
 * A PIECE WHOSE LINK DOES NOT START WITH https:// CANNOT BE PICKED. The
 * server takes only an https link for a block, so such a row is shown in the
 * picker with the reason and cannot be pressed (pieceBlocker), and a save
 * never fails on it.
 */
import { storedProviderLabel } from '@/config/admin';
import { pickNoteWords, pickOutcome, textAfterPick, wroteAfterPick } from '@/lib/pickedText';
import { recordField, recordLink, recordTitle } from '@/lib/recordSources';

/** The longest title, summary and label a block keeps; the server cuts at the same lengths. */
export const BLOCK_LIMITS = Object.freeze({ title: 160, summary: 280, label: 40 });

/** What a live piece's row is asked to carry besides its title, date, link and technology. */
export const PIECE_FIELDS = Object.freeze(['summary']);

/** Why a live piece cannot be a block, in words that read after a count in the picker. */
export const NOT_HTTPS = 'without an https link';

/** The form before anything is typed or picked. */
export const EMPTY_BLOCK_FORM = Object.freeze({
  title: '',
  url: '',
  summary: '',
  imageUrl: '',
  pick: null,
});

/** The boxes a pick may write, with the names the note calls them by. */
const PICKED_BOXES = Object.freeze(['title', 'summary']);

const NOTHING_WRITTEN = Object.freeze({ title: '', summary: '' });

const isHttps = (link) => /^https:\/\//i.test(link);

/**
 * The picker's rule for this form: a piece can be picked only when its link
 * starts with https://, which is the only kind the server takes for a block.
 * A piece with an http:// link, or with none, says why and cannot be pressed.
 */
export const pieceBlocker = (row) => (isHttps(recordLink(row)) ? '' : NOT_HTTPS);

/**
 * The form after a live piece is picked (the header of this file says what
 * goes where).
 *
 * @param {object} form the form as it is now
 * @param {object} row the picked row, `{ id, title, url, technology, summary? }`
 */
export function blockFormWithPickedPiece(form, row) {
  const wrote = form.pick?.wrote || NOTHING_WRITTEN;
  const url = recordLink(row);
  const picked = {
    title: recordTitle(row).slice(0, BLOCK_LIMITS.title),
    summary: recordField(row, 'summary').slice(0, BLOCK_LIMITS.summary),
  };
  // Each of these looks at one box: what it holds, what the last pick wrote, what this pick has.
  const each = (rule) =>
    Object.fromEntries(
      PICKED_BOXES.map((name) => [name, rule(form[name], wrote[name], picked[name])])
    );
  const did = each(pickOutcome);
  return {
    ...form,
    url,
    ...each(textAfterPick),
    pick: {
      contentId: row.id,
      url,
      label: recordField(row, 'technology').slice(0, BLOCK_LIMITS.label),
      wrote: each(wroteAfterPick),
      note: pickNoteWords('a live piece', [
        ['link', 'filled'],
        ['title', did.title],
        ['summary', did.summary],
      ]),
    },
  };
}

/**
 * The form after the owner types in Title or Summary. What is there now is
 * the owner's, so the note of what a pick wrote in that box is dropped, even
 * when the owner types the very words a pick once put there.
 *
 * @param {object} form the form as it is now
 * @param {'title'|'summary'} name the box that was typed in
 * @param {string} value what it holds now
 */
export function blockFormWithTypedText(form, name, value) {
  const pick = form.pick && { ...form.pick, wrote: { ...form.pick.wrote, [name]: '' } };
  return { ...form, [name]: value, pick };
}

/** Whether Link is still the address of the piece that was picked, so the block is still that piece. */
export function pickStillHolds(form) {
  return Boolean(form.pick) && form.url.trim() === form.pick.url;
}

/**
 * The line under Link: what the last pick filled and what it left as typed,
 * and the label the block will carry. Nothing once the link is no longer
 * the picked piece's, because the block is then the owner's own.
 *
 * The label is shown the way the rest of the admin shows a technology ('Aws'
 * as 'AWS'); what is stored and sent is unchanged.
 */
export function blockPickNote(form) {
  if (!pickStillHolds(form)) return '';
  const { note, label } = form.pick;
  return label ? `${note} Label: ${storedProviderLabel(label)}.` : note;
}

/** Why the form cannot be a block yet, as a sentence for the owner, or '' when it can. */
export function blockError(form) {
  if (!form.title.trim()) return 'Give the block a title.';
  if (!isHttps(form.url.trim())) return 'The link must start with https://.';
  return '';
}

/**
 * The form as the block the issue keeps. A box left empty is left out, and
 * the picked piece's id and label go along only while the link is still that
 * piece's.
 */
export function blockFromForm(form) {
  const block = {
    manual: true,
    title: form.title.trim().slice(0, BLOCK_LIMITS.title),
    url: form.url.trim(),
  };
  const summary = form.summary.trim().slice(0, BLOCK_LIMITS.summary);
  if (summary) block.summary = summary;
  if (form.imageUrl) block.imageUrl = form.imageUrl;
  if (!pickStillHolds(form)) return block;
  if (form.pick.label) block.label = form.pick.label;
  return { ...block, contentId: form.pick.contentId };
}
