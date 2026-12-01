/**
 * The study guide form's rules for a picked certification (#1984). Pure
 * functions, so GenerateTab.jsx only draws.
 *
 * The form's Pick button lists the certifications the Certifications Page
 * holds. The one pressed fills three things, and each can still be typed or
 * chosen by hand afterwards:
 *
 *   - Exam code: the certification's code ("EX-100"), when its row carries
 *     one.
 *   - Certification title: its name. A certification with no name of its own
 *     arrives named "Certification <id>" (the server's stand-in); that is
 *     not written.
 *   - Platform: only when the rule below can tell which one it is.
 *
 * THE STUDY GUIDE LINK IS NOT FILLED. A certification's own link is the page
 * that proves the owner holds it. That is not a study guide, and a run
 * started on it would fail. The link is typed by hand.
 *
 * A CERTIFICATION WITH NO EXAM CODE CAN STILL BE PICKED. Its title and its
 * platform are still worth having, and the form does not start a run without
 * an exam code, so nothing wrong can come of it. The line under the box says
 * that no code came with the pick. (Refusing such a row would also make
 * every row unpickable against a server too old to send the code.)
 *
 * A box the certification has nothing for follows the one rule in
 * lib/pickedText.js: the owner's own typing is kept, and what an earlier
 * pick wrote is not left beside this one.
 */
import { detectIssuer } from '@/lib/certIssuers';
import { GENERATE_PLATFORMS } from '@/lib/listenAndLearn';
import { textAfterPick } from '@/lib/pickedText';
import { recordField, recordTitle } from '@/lib/recordSources';

/** What a certification's row is asked to carry besides its title, date, link and technology. */
export const CERTIFICATION_FIELDS = Object.freeze(['examCode']);

/** The note of what the last pick wrote in each box, before any pick. */
export const NOTHING_PICKED = Object.freeze({ examCode: '', certTitle: '' });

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
 *      platform is then left as the owner set it.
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

/** The line under Exam code after a pick: what the pick filled, and that no code came when none did. */
function pickNote({ examCode, certTitle, platform }) {
  const filled = [examCode && 'exam code', certTitle && 'title', platform && 'platform'];
  const said = filled.filter(Boolean).join(', ');
  const first = said
    ? `Filled from the certification: ${said}.`
    : 'The certification filled nothing.';
  return examCode ? first : `${first} No exam code came with it.`;
}

/**
 * The form after a certification is picked.
 *
 * @param {{ platform: string, examCode: string, studyGuideUrl: string, certTitle: string }} form the form as it is now
 * @param {{ examCode: string, certTitle: string }} wrote what the last pick wrote in each box (NOTHING_PICKED before any)
 * @param {object} row the picked row, `{ id, title, technology, examCode? }`
 * @returns {{ form: object, wrote: object, note: string }} the form to show, the new note of what this pick wrote, and the line that says what it filled
 */
export function formWithPickedCertification(form, wrote, row) {
  const examCode = recordField(row, 'examCode');
  const certTitle = recordTitle(row);
  const platform = platformForTechnology(recordField(row, 'technology'));
  return {
    form: {
      ...form,
      platform: platform || form.platform,
      examCode: textAfterPick(form.examCode, wrote.examCode, examCode),
      certTitle: textAfterPick(form.certTitle, wrote.certTitle, certTitle),
    },
    wrote: { examCode, certTitle },
    note: pickNote({ examCode, certTitle, platform }),
  };
}
