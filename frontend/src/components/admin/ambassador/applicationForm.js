/**
 * The typed part of an application (dates, notes, answers, links) as a draft:
 * what is in the boxes (`form`) beside the stored values each box started
 * from (`base`). Keeping both is what lets a draft stay open for hours, or
 * while the same application is saved elsewhere, and lose nothing:
 *
 *   - a box that was not touched follows what is stored;
 *   - a save sends only the boxes that were touched;
 *   - a box touched here and changed in storage since is a conflict, and the
 *     owner chooses. It is never saved over without being asked.
 *
 * Pure: ApplicationWorkspace.jsx holds the state.
 */

/** The API's application as the form edits it: missing values are empty text. */
export function workspaceForm(application) {
  const a = application || {};
  return {
    title: a.title || '',
    qualificationPeriod: {
      start: a.qualificationPeriod?.start || '',
      end: a.qualificationPeriod?.end || '',
    },
    applicationDate: a.applicationDate || '',
    submissionDeadline: a.submissionDeadline || '',
    decisionDate: a.decisionDate || '',
    startDate: a.startDate || '',
    expirationDate: a.expirationDate || '',
    renewalDate: a.renewalDate || '',
    notes: a.notes || '',
    reviewerFeedback: a.reviewerFeedback || '',
    responses: (a.responses || []).map((r) => ({
      questionId: r.questionId || '',
      text: r.text || '',
    })),
    links: (a.links || []).map((l) => ({ label: l.label || '', url: l.url || '' })),
    badgeImageUrl: a.badgeImageUrl || '',
    private: a.private !== false,
  };
}

/** What a save sends: dates as plain days or null, empties as null, lists cleaned. */
export function workspacePayload(form) {
  const day = (v) => (v ? v : null);
  return {
    title: form.title.trim(),
    qualificationPeriod:
      form.qualificationPeriod.start || form.qualificationPeriod.end
        ? { start: day(form.qualificationPeriod.start), end: day(form.qualificationPeriod.end) }
        : null,
    applicationDate: day(form.applicationDate),
    submissionDeadline: day(form.submissionDeadline),
    decisionDate: day(form.decisionDate),
    startDate: day(form.startDate),
    expirationDate: day(form.expirationDate),
    renewalDate: day(form.renewalDate),
    notes: form.notes,
    reviewerFeedback: form.reviewerFeedback,
    responses: form.responses
      .filter((r) => r.questionId.trim())
      .map((r) => ({ questionId: r.questionId.trim(), text: r.text })),
    links: form.links
      .filter((l) => l.url.trim())
      .map((l) => ({ label: l.label.trim() || l.url.trim(), url: l.url.trim() })),
    badgeImageUrl: form.badgeImageUrl.trim() || null,
    private: form.private,
  };
}

const LABELS = {
  title: 'Title',
  qualificationPeriod: 'Qualification period',
  applicationDate: 'Application date',
  submissionDeadline: 'Submission deadline',
  decisionDate: 'Decision date',
  startDate: 'Start date',
  expirationDate: 'Expiration date',
  renewalDate: 'Renewal date',
  notes: 'Notes',
  reviewerFeedback: 'Reviewer feedback',
  responses: 'Responses',
  links: 'Links',
  badgeImageUrl: 'Badge image URL',
  private: 'Private',
};
export const fieldLabel = (key) => LABELS[key] ?? key;

/** The boxes whose saved form differs between two forms. */
function differing(a, b) {
  const [left, right] = [workspacePayload(a), workspacePayload(b)];
  return Object.keys(left).filter(
    (key) => JSON.stringify(left[key]) !== JSON.stringify(right[key])
  );
}

export const freshDraft = (application) => {
  const form = workspaceForm(application);
  return { form, base: form };
};

/** The boxes that were touched, and so what a save has to send. */
export const touched = (draft) => differing(draft.form, draft.base);

/** The boxes touched here whose stored value has changed since, to something else. */
export function conflicts(draft, application) {
  const stored = workspaceForm(application);
  const [mine, theirs] = [touched(draft), differing(stored, draft.base)];
  const apart = differing(stored, draft.form);
  return mine.filter((key) => theirs.includes(key) && apart.includes(key));
}

const take = (into, from, keys) => ({
  ...into,
  ...Object.fromEntries(keys.map((key) => [key, from[key]])),
});

/**
 * The draft beside what is stored now: untouched boxes take the stored value,
 * and one whose typed value has become the stored one counts as saved. The
 * same object comes back when nothing changed.
 */
export function followStored(draft, application) {
  const stored = workspaceForm(application);
  const changed = differing(stored, draft.base);
  if (changed.length === 0) return draft;
  const mine = touched(draft);
  const apart = differing(stored, draft.form);
  const untouched = changed.filter((key) => !mine.includes(key));
  const saved = changed.filter((key) => mine.includes(key) && !apart.includes(key));
  if (untouched.length + saved.length === 0) return draft;
  return {
    form: take(draft.form, stored, untouched),
    base: take(draft.base, stored, [...untouched, ...saved]),
  };
}

/** Settle conflicts: keep what was typed, or take what is stored. */
export function settle(draft, application, keys, { keepMine }) {
  const stored = workspaceForm(application);
  return {
    form: keepMine ? draft.form : take(draft.form, stored, keys),
    base: take(draft.base, stored, keys),
  };
}

/** After a save of `sent` (a form) landed: those boxes started from what was sent. */
export const afterSave = (draft, sent, keys) => ({ ...draft, base: take(draft.base, sent, keys) });
