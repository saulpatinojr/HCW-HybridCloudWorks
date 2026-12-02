/**
 * What a box of a form holds after a pick (#1984).
 *
 * Some forms fill several boxes from one picked record: a Link Hub post
 * takes a live piece's link and its title as the caption; a newsletter block
 * takes a live piece's link, title and summary; the study guide form takes a
 * certification's exam code, study guide link and title; the interview form
 * takes a stored recording's transcript and title. This file is the rule for
 * a box that may already have something in it, so every such form answers
 * the same way.
 *
 * THE RULE: A PICK NEVER REPLACES WHAT THE OWNER TYPED. A pick writes a box
 * only when the box is empty, or still holds exactly what an earlier pick
 * wrote.
 *
 *   - The box is empty: it takes what the picked record has for it (which
 *     may be nothing).
 *   - The box still holds exactly what an earlier pick wrote: those are the
 *     earlier record's words, not the owner's, so they are replaced by this
 *     record's. If this record has nothing for the box, the box is emptied;
 *     otherwise one record's words would sit beside another's.
 *   - The box holds anything else: it is the owner's own typing, and it is
 *     left as it is, whatever the picked record has.
 *
 * HOW A FORM KNOWS WHAT A PICK WROTE. It keeps a note beside each box: the
 * text the last pick put there (`wrote`), '' when no pick has. The form
 * empties that note as soon as the owner types in the box, so text the owner
 * has touched is the owner's from then on, even if they type the very words
 * a pick once put there.
 *
 * ONE THING IS ALWAYS REPLACED: the link itself, in a form whose Pick button
 * sits beside its link box. Picking a record there means "use this record's
 * link", and the forms write it without asking this file.
 */

/**
 * Whether what a box holds is the owner's own typing: something is there,
 * and it is not what the last pick wrote.
 *
 * @param {string} now what the box holds
 * @param {string} wrote what the last pick wrote in it, '' when no pick has
 * @returns {boolean}
 */
export function isOwnText(now, wrote) {
  const held = String(now ?? '');
  return held.trim() !== '' && held !== (wrote || '');
}

/**
 * What a box holds after a pick, always as text.
 *
 * @param {string} now what the box holds
 * @param {string} wrote what the last pick wrote in it, '' when no pick has
 * @param {string} picked what this pick has for it, '' when it has nothing
 * @returns {string}
 */
export function textAfterPick(now, wrote, picked) {
  return isOwnText(now, wrote) ? String(now ?? '') : String(picked ?? '');
}

/**
 * What a pick did to a box, as one word a form can count:
 *
 *   'kept'    the owner's own typing was left as it was
 *   'filled'  the pick wrote something
 *   'empty'   the record had nothing for the box, and the box holds nothing
 *
 * @param {string} now what the box held before the pick
 * @param {string} wrote what the last pick wrote in it, '' when no pick has
 * @param {string} picked what this pick has for it, '' when it has nothing
 * @returns {'kept'|'filled'|'empty'}
 */
export function pickOutcome(now, wrote, picked) {
  if (isOwnText(now, wrote)) return 'kept';
  return picked ? 'filled' : 'empty';
}

/**
 * The note a form keeps beside a box after a pick: what the pick wrote
 * there, or '' when the owner's own typing was kept, so that no pick's note
 * stays with words that are the owner's.
 *
 * @param {string} now what the box held before the pick
 * @param {string} wrote what the last pick wrote in it, '' when no pick has
 * @param {string} picked what this pick has for it, '' when it has nothing
 * @returns {string}
 */
export function wroteAfterPick(now, wrote, picked) {
  return isOwnText(now, wrote) ? '' : String(picked ?? '');
}

/**
 * The sentence a form shows after a pick: which boxes the pick filled, and
 * which it left as the owner typed or chose them.
 *
 *   "Filled from the certification: exam code. Left as you had it: title."
 *
 * @param {string} source what was picked, in words that follow "from": "the certification"
 * @param {Array<[string, 'kept'|'filled'|'empty']>} boxes each box's name on screen and what the pick did to it
 * @returns {string}
 */
export function pickNoteWords(source, boxes) {
  const named = (outcome) =>
    boxes
      .filter(([, did]) => did === outcome)
      .map(([name]) => name)
      .join(', ');
  const filled = named('filled');
  const kept = named('kept');
  const first = filled ? `Filled from ${source}: ${filled}.` : `Nothing was filled from ${source}.`;
  return kept ? `${first} Left as you had it: ${kept}.` : first;
}

/**
 * What one pick does to several boxes of a form, worked out once for every
 * form that fills more than one box (the newsletter block, the study guide
 * form, the interview form). Each box is judged on its own by the rule at
 * the top of this file; nothing here knows what the boxes are for.
 *
 * @param {object} form what each box holds now, by the box's name in the form
 * @param {object} wrote what the last pick wrote in each box, by the same names ('' where no pick has)
 * @param {object} picked what this pick has for each box, by the same names ('' where it has nothing)
 * @param {Array<[string, string]>} boxes the boxes this pick may write, in the order the line names them: each one's name in the form, then the words the line calls it by
 * @returns {{ patch: object, wrote: object, did: object, outcomes: Array<[string, 'kept'|'filled'|'empty']> }}
 *   `patch` is what each of those boxes holds after the pick, `wrote` the
 *   new note of what this pick wrote in each, and `did` what the pick did to
 *   each, all by the box's name. `outcomes` is `did` again in the boxes'
 *   order with their words, which is what `pickNoteWords` takes. A box that
 *   is not in `boxes` is in none of them: the caller keeps its own value and
 *   its own note for it.
 */
export function pickIntoBoxes(form, wrote, picked, boxes) {
  const each = (rule) =>
    Object.fromEntries(boxes.map(([name]) => [name, rule(form[name], wrote[name], picked[name])]));
  const did = each(pickOutcome);
  return {
    patch: each(textAfterPick),
    wrote: each(wroteAfterPick),
    did,
    outcomes: boxes.map(([name, words]) => [words, did[name]]),
  };
}
