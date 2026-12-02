/**
 * The study guide form's rules for a picked certification (#1984). Pure
 * functions, so GenerateTab.jsx only draws.
 *
 * The form's Pick button lists the certifications the Certifications Page
 * holds. The one pressed can fill four things:
 *
 *   - Exam code: the certification's code ("EX-100"), when its row carries
 *     one.
 *   - Study guide link: the study guide link the certification stores (the
 *     page that lists the exam's weighted skill areas), when it stores one.
 *   - Certification title: its name. A certification with no name of its own
 *     arrives named "Certification <id>" (the server's stand-in); that is
 *     not written.
 *   - Platform: only when the rule below can tell which one it is.
 *
 * A PICK NEVER REPLACES WHAT THE OWNER TYPED OR CHOSE. It writes a box only
 * when the box is empty or still holds exactly what an earlier pick wrote
 * (lib/pickedText.js has the one rule every form follows). The platform
 * pull-down counts as untouched while it shows what the form opened on, or
 * what an earlier pick chose. The line under Exam code says what the pick
 * filled and what it left as it was.
 *
 * THE STUDY GUIDE LINK COMES FROM ONE FIELD ONLY: the certification's own
 * study guide link (`studyGuideUrl`, set in the certification editor). A
 * certification's other link, the row's `url`, is the page that proves the
 * owner holds it. That is never used here: it is not a study guide, and a
 * run started on it would fail. The link is written only when it is a whole
 * `https://` address the run will take (lib/studyGuideLink.js), and it is
 * written into the Study guide link box, where the owner sees it before the
 * run starts and can change it.
 *
 * A LINK FROM AN EARLIER PICK DOES NOT STAY BESIDE ANOTHER CERTIFICATION. If
 * the link box still holds the link an earlier pick wrote and the
 * certification picked now stores none, the box is emptied: a run for this
 * exam code must not read the other exam's study guide. The line then also
 * says "The earlier link was removed.", so the owner is told that something
 * was taken out and not only that nothing came.
 *
 * A CERTIFICATION WITH NO EXAM CODE OR NO STUDY GUIDE LINK CAN STILL BE
 * PICKED. What it does have is still worth filling, and the form does not
 * start a run without an exam code and a link, so nothing wrong can come of
 * it. The line under Exam code says what did not come with the pick.
 * (Refusing such a row would also make every row unpickable against a server
 * too old to send the fields.)
 */
import { detectIssuer } from '@/lib/certIssuers';
import { GENERATE_PLATFORMS } from '@/lib/listenAndLearn';
import { pickIntoBoxes, pickNoteWords } from '@/lib/pickedText';
import { recordField, recordTitle } from '@/lib/recordSources';
import { studyGuideLink } from '@/lib/studyGuideLink';

/** What a certification's row is asked to carry besides its title, date, link and technology. */
export const CERTIFICATION_FIELDS = Object.freeze(['examCode', 'studyGuideUrl']);

/** The form as the tab opens it. A run is started with exactly these four fields. */
export const EMPTY_GENERATE_FORM = Object.freeze({
  platform: 'azure',
  examCode: '',
  studyGuideUrl: '',
  certTitle: '',
});

/**
 * The note of what a pick wrote in each box, before any pick. The platform
 * the form opens on is noted as if a pick chose it, because nobody chose it
 * yet: a pick may change it until the owner does.
 */
export const NOTHING_PICKED = Object.freeze({
  examCode: '',
  studyGuideUrl: '',
  certTitle: '',
  platform: EMPTY_GENERATE_FORM.platform,
});

/**
 * The form's platform for a certification's technology, or '' when it cannot
 * be told. A row's technology is the certification's vendor, or its issuer
 * when no vendor is on file ("Microsoft", "Amazon Web Services").
 *
 * THE RULE. Capitals and the spaces around the text are ignored, and nothing
 * else is: no part of a longer name is matched.
 *
 *   1. The text is itself one of the form's platforms ("azure", "aws"): that
 *      platform.
 *   2. The text is the name, or a listed other name, of an issuer in the
 *      site's own issuer list (lib/certIssuers.js `detectIssuer`), and that
 *      issuer's vendor is one of the form's platforms: that platform. So
 *      "Microsoft" is azure, and "Amazon Web Services" and "AWS" are aws.
 *   3. Anything else ("Microsoft Azure", "Google Cloud", nothing): ''. The
 *      platform is then left as it is.
 *
 * @param {string} technology a certification row's `technology`
 * @returns {string} a value from GENERATE_PLATFORMS, or ''
 */
export function platformForTechnology(technology) {
  const name = String(technology ?? '')
    .trim()
    .toLowerCase();
  if (GENERATE_PLATFORMS.includes(name)) return name;
  const vendor = detectIssuer(name)?.vendor;
  return GENERATE_PLATFORMS.includes(vendor) ? vendor : '';
}

/** The boxes a pick may write, with the names the line under Exam code calls them by. */
const PICKED_BOXES = Object.freeze([
  ['examCode', 'exam code'],
  ['studyGuideUrl', 'study guide link'],
  ['certTitle', 'title'],
  ['platform', 'platform'],
]);

/**
 * What the picked certification has for each box. The platform is '' when
 * the rule cannot tell it, and the box is then left out of the pick
 * altogether: it is neither filled nor emptied.
 */
function pickedFrom(row) {
  return {
    examCode: recordField(row, 'examCode'),
    // The certification's own study guide link, never the row's `url`.
    studyGuideUrl: studyGuideLink(recordField(row, 'studyGuideUrl')),
    certTitle: recordTitle(row),
    platform: platformForTechnology(recordField(row, 'technology')),
  };
}

/**
 * The form after a certification is picked.
 *
 * @param {{ platform: string, examCode: string, studyGuideUrl: string, certTitle: string }} form the form as it is now
 * @param {{ examCode: string, studyGuideUrl: string, certTitle: string, platform: string }} wrote what the last pick wrote in each box (NOTHING_PICKED before any)
 * @param {object} row the picked row, `{ id, title, technology, examCode?, studyGuideUrl? }`
 * @returns {{ form: object, wrote: object, note: string }} the form to show, the new note of what this pick wrote, and the line that says what it filled
 */
export function formWithPickedCertification(form, wrote, row) {
  const picked = pickedFrom(row);
  // A platform the rule could not tell is not part of this pick.
  const boxes = PICKED_BOXES.filter(([name]) => name !== 'platform' || picked.platform);
  const pick = pickIntoBoxes(form, wrote, picked, boxes);
  const note = pickNoteWords('the certification', pick.outcomes);
  return {
    form: { ...form, ...pick.patch },
    wrote: { ...wrote, ...pick.wrote },
    note: [note, nothingCameWords(pick.did), linkRemovedWords(form, pick.did)]
      .filter(Boolean)
      .join(' '),
  };
}

/** What the line adds when a pick took an earlier pick's link out of the link box. */
export const LINK_REMOVED_WORDS = 'The earlier link was removed.';

/**
 * LINK_REMOVED_WORDS when the link box held something before the pick and is
 * empty after it; '' otherwise. A box is emptied only when it still held
 * what an earlier pick wrote, so this is never said about a link the owner
 * typed (that one is kept).
 */
function linkRemovedWords(form, did) {
  const held = String(form.studyGuideUrl ?? '').trim() !== '';
  return held && did.studyGuideUrl === 'empty' ? LINK_REMOVED_WORDS : '';
}

/** The boxes whose record may simply have nothing for them, which the line then says. */
const MAY_BE_MISSING = Object.freeze(['examCode', 'studyGuideUrl']);

/**
 * "No exam code came with it.", "No study guide link came with it." or "No
 * exam code or study guide link came with it.": what the certification did
 * not have, for the boxes that are empty after the pick. '' when it had both,
 * or when the box holds the owner's own typing (the line then says it was
 * left as it was).
 */
function nothingCameWords(did) {
  const missing = PICKED_BOXES.filter(
    ([name]) => MAY_BE_MISSING.includes(name) && did[name] === 'empty'
  ).map(([, words]) => words);
  return missing.length > 0 ? `No ${missing.join(' or ')} came with it.` : '';
}

/**
 * The note of what a pick wrote, after the owner types in a box or chooses a
 * platform. What is there now is the owner's, so the note for that box is
 * dropped, and no later pick replaces it.
 *
 * @param {{ examCode: string, studyGuideUrl: string, certTitle: string, platform: string }} wrote
 * @param {'examCode'|'studyGuideUrl'|'certTitle'|'platform'} name the box the owner changed
 */
export function wroteAfterOwnChange(wrote, name) {
  return { ...wrote, [name]: '' };
}
