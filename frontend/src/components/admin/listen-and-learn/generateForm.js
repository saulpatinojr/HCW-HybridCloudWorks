/**
 * The study guide form's rules for a picked certification (#1984). Pure
 * functions, so GenerateTab.jsx only draws.
 *
 * The form's Pick button lists the certifications the Certifications Page
 * holds. The one pressed can fill three things:
 *
 *   - Exam code: the certification's code ("EX-100"), when its row carries
 *     one.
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
 * THE STUDY GUIDE LINK IS NOT FILLED YET. It is typed by hand in this part.
 * The next part of #1984 fills it from the study guide link a certification
 * can now store. A certification's other link, the page that proves the
 * owner holds it, is never used here: it is not a study guide, and a run
 * started on it would fail.
 *
 * A CERTIFICATION WITH NO EXAM CODE CAN STILL BE PICKED. Its title and its
 * platform are still worth having, and the form does not start a run without
 * an exam code, so nothing wrong can come of it. The line under the box says
 * that no code came with the pick. (Refusing such a row would also make
 * every row unpickable against a server too old to send the code.)
 */
import { detectIssuer } from '@/lib/certIssuers';
import { GENERATE_PLATFORMS } from '@/lib/listenAndLearn';
import { pickNoteWords, pickOutcome, textAfterPick, wroteAfterPick } from '@/lib/pickedText';
import { recordField, recordTitle } from '@/lib/recordSources';

/** What a certification's row is asked to carry besides its title, date, link and technology. */
export const CERTIFICATION_FIELDS = Object.freeze(['examCode']);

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
    certTitle: recordTitle(row),
    platform: platformForTechnology(recordField(row, 'technology')),
  };
}

/**
 * The form after a certification is picked.
 *
 * @param {{ platform: string, examCode: string, studyGuideUrl: string, certTitle: string }} form the form as it is now
 * @param {{ examCode: string, certTitle: string, platform: string }} wrote what the last pick wrote in each box (NOTHING_PICKED before any)
 * @param {object} row the picked row, `{ id, title, technology, examCode? }`
 * @returns {{ form: object, wrote: object, note: string }} the form to show, the new note of what this pick wrote, and the line that says what it filled
 */
export function formWithPickedCertification(form, wrote, row) {
  const picked = pickedFrom(row);
  // A platform the rule could not tell is not part of this pick.
  const boxes = PICKED_BOXES.filter(([name]) => name !== 'platform' || picked.platform);
  const each = (rule) =>
    Object.fromEntries(boxes.map(([name]) => [name, rule(form[name], wrote[name], picked[name])]));
  const did = each(pickOutcome);
  const note = pickNoteWords(
    'the certification',
    boxes.map(([name, words]) => [words, did[name]])
  );
  return {
    form: { ...form, ...each(textAfterPick) },
    wrote: { ...wrote, ...each(wroteAfterPick) },
    note: did.examCode === 'empty' ? `${note} No exam code came with it.` : note,
  };
}

/**
 * The note of what a pick wrote, after the owner types in a box or chooses a
 * platform. What is there now is the owner's, so the note for that box is
 * dropped, and no later pick replaces it.
 *
 * @param {{ examCode: string, certTitle: string, platform: string }} wrote
 * @param {'examCode'|'certTitle'|'platform'} name the box the owner changed
 */
export function wroteAfterOwnChange(wrote, name) {
  return { ...wrote, [name]: '' };
}
