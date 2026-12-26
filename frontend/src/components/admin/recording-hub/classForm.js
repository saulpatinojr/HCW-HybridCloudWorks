/**
 * The rules of the "Make an audio class" form (ADR 0055), kept apart from the
 * dialog that draws it: what a picked certification fills, what is sent, and
 * the words for each way it can end.
 */
import { platformForTechnology } from '@/components/admin/listen-and-learn/generateForm';
import { navItemById } from '@/config/adminNav';
import { pickIntoBoxes, pickNoteWords } from '@/lib/pickedText';
import { recordField, recordTitle } from '@/lib/recordSources';

/** The longest class title the server takes. */
export const MAX_CLASS_TITLE = 120;

export const EMPTY_CLASS_FORM = Object.freeze({
  platform: 'azure',
  examCode: '',
  title: '',
  // The picked certification's name and the code it came with. The name is
  // sent only while the form still holds that code.
  cert: null,
});

/** The platform the form opens on counts as untouched, so a pick may change it. */
export const NOTHING_WROTE = Object.freeze({ platform: EMPTY_CLASS_FORM.platform, examCode: '' });

/** The form after a certification is picked: `{ form, wrote, note }`. */
export function classFormAfterPick(form, wrote, row) {
  const picked = {
    platform: platformForTechnology(recordField(row, 'technology')),
    examCode: recordField(row, 'examCode'),
  };
  const boxes = [
    ['examCode', 'exam code'],
    ['platform', 'platform'],
  ].filter(([name]) => name !== 'platform' || picked.platform);
  const pick = pickIntoBoxes(form, wrote, picked, boxes);
  const missing = pick.did.examCode === 'empty' ? ' No exam code came with it.' : '';
  return {
    form: { ...form, ...pick.patch, cert: { code: picked.examCode, title: recordTitle(row) } },
    wrote: { ...wrote, ...pick.wrote },
    note: `${pickNoteWords('the certification', pick.outcomes)}${missing}`,
  };
}

/** What is sent: only what the owner gave, and the certification's name when it is this exam's. */
export function classRequest(form, recording, { again = false } = {}) {
  const examCode = form.examCode.trim();
  const title = form.title.trim();
  const certTitle = form.cert?.code && form.cert.code === examCode ? form.cert.title : '';
  return {
    platform: form.platform,
    examCode,
    ...recording,
    ...(title ? { title } : {}),
    ...(certTitle ? { certTitle } : {}),
    ...(again ? { again: true } : {}),
  };
}

/** A route the live server does not have yet answers 404 or 405 with no sentence of its own. */
/** The page a class lands on, by its name in the menu. */
export const LEARN_PAGE = navItemById('listen-and-learn').label;

const isMissingRoute = (error) =>
  [404, 405].includes(error?.status) && /failed with HTTP 40[45]/.test(error?.message || '');

/** Why nothing was made, in words the owner can act on. */
export function classProblem(error) {
  if (isMissingRoute(error)) {
    return 'Audio classes can be made here once the server update is in.';
  }
  if (error?.code === 'JOB_WAIT_EXCEEDED') {
    return `The class is still being made. It appears on ${LEARN_PAGE}, on the Review tab, when it is done.`;
  }
  return error?.message || 'The class was not made. Try again.';
}

/**
 * How it ended: `{ state, areaSlug, words }`.
 *   'exists'  the recording already has a class in this book
 *   'done'    a draft was made
 *   'failed'  the job stopped
 */
export function classOutcome(answer) {
  if (answer?.alreadyMade) return existing(answer);
  if (answer?.status !== 'succeeded') {
    const reason = answer?.error?.message || answer?.error;
    return {
      state: 'failed',
      words: typeof reason === 'string' && reason ? reason : 'The class was not made. Try again.',
    };
  }
  const result = answer.result || {};
  if (result.alreadyMade) return existing(result);
  if (!result.areaSlug || result.failed > 0 || result.status === 'failed') {
    return {
      state: 'failed',
      areaSlug: result.areaSlug,
      words: `The class was not written. Open ${LEARN_PAGE} to see why, or try again.`,
    };
  }
  const noAudio = result.audioError ? ` It has no audio yet: ${result.audioError}` : '';
  return {
    state: 'done',
    areaSlug: result.areaSlug,
    words: `A draft class is ready to review.${noAudio}`,
  };
}

const LIVE = new Set(['published', 'archived']);

function existing({ areaSlug, status }) {
  const live = LIVE.has(status);
  return {
    state: 'exists',
    areaSlug,
    // A class on the site cannot be made again as it stands; the server refuses.
    canRemake: !live,
    words: live
      ? `This recording already has a class for this exam, and it is ${status}. Set it back to draft on ${LEARN_PAGE} before making it again.`
      : 'This recording already has a class for this exam. Nothing was made or spent.',
  };
}
