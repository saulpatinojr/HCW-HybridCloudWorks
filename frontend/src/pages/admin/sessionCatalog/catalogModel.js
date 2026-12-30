/**
 * The Session catalog page's rules (#2161). The server half, and the rules
 * these mirror, is functions/src/lib/session-catalog/ (model.js and the
 * fixed lists in lists.js, which catalogModel.test.js holds this copy to).
 * The API is the rule; this file only shapes the form and the request.
 */

export const CATALOG_ROUTE = 'cms/session-catalog';
export const entryRoute = (catalogId) => `${CATALOG_ROUTE}/${encodeURIComponent(catalogId)}`;
/** An entry's session profile, and the PDF of its sheet (#2451). */
export const profileRoute = (catalogId) => `${entryRoute(catalogId)}/profile`;
export const sheetRoute = (catalogId) => `${entryRoute(catalogId)}/sheet`;

/** How every write of the catalog reads a refusal: 412 means another tab saved first. */
export const writeOptions = (fallback) => ({
  fallback,
  conflictStatus: 412,
  conflictMessage: 'This entry was changed somewhere else.',
});

/** The lowest role that may open the catalog (functions/src/lib/session-catalog/model.js CATALOG_ROLE). */
export const CATALOG_MIN_ROLE = 'super_admin';

export const STATUSES = Object.freeze(['primary', 'alternate', 'supporting', 'retired']);
export const LEVELS = Object.freeze([100, 200, 300, 400]);
export const FORMATS = Object.freeze([
  'session',
  'lightning',
  'workshop',
  'panel',
  'keynote',
  'demo',
  'other',
]);
export const TRACKS = Object.freeze([
  'Cloud Infrastructure',
  'Architecture',
  'Migration and Modernization',
  'Networking',
  'Security and Identity',
  'Management and Governance',
  'DevOps and Automation',
  'Data and AI',
  'Developer',
  'Career and Community',
]);
export const INTERNAL_FIELDS = Object.freeze([
  'titleRationale',
  'acceptanceScore',
  'reviewerNotes',
]);
export const SHORT_750_MAX = 750;

/*
 * Session profiles (#2451). Copies of the server's lists in
 * functions/src/lib/session-catalog/lists.js, held to them by
 * lists-mirror.test.js. What the page does with them is in profileModel.js.
 */
export const TRACKER_STATUSES = Object.freeze(['planned', 'submitted', 'approved', 'not_approved']);
export const TRACKER_LABELS = Object.freeze({
  planned: 'Planned',
  submitted: 'Submitted (waiting)',
  approved: 'Approved',
  not_approved: 'Not approved',
});
/** Placeholder items until the owner gives the real list (design note, decision D4). */
export const PROFILE_CHECKLIST = Object.freeze([
  Object.freeze({ key: 'short-abstract-length', label: 'Short abstract within its word count' }),
  Object.freeze({
    key: 'full-description-length',
    label: 'Full description within its word count',
  }),
  Object.freeze({ key: 'three-objectives', label: 'Exactly three learning objectives' }),
  Object.freeze({ key: 'speaker-current', label: 'Speaker bio and headshot current' }),
  Object.freeze({ key: 'demo-tested', label: 'Demo tested end to end' }),
  Object.freeze({ key: 'committee-note-reviewed', label: 'Program-committee note reviewed' }),
]);
export const PROFILE_LIMITS = Object.freeze({
  checklistItems: 30,
  trackerRows: 50,
  venueChars: 200,
  checklistLabelChars: 200,
  sheetBytes: 10 * 1024 * 1024,
  basedOnSteps: 20,
});

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

export const PRIVATE_BANNER =
  'Private. Only signed-in admins see this. Nothing here is shown on the public site.';

/** A title as a suggested catalog id: lower case, hyphens, at most 80 characters. */
export function slugFromTitle(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Text fields: one box each. */
export const TEXT_FIELDS = Object.freeze([
  'title',
  'titleRationale',
  'prerequisites',
  'language',
  'shortDescription',
  'shortDescription750',
  'abstract',
  'demoDescription',
  'attendeeTakeaway',
  'takeawayMaterials',
  'committeeNote',
  'labRepoUrl',
  'slidesUrl',
  'demoUrl',
  'organizerNote',
  'reviewerNotes',
  'bestProgramFit',
]);

/** List fields typed one item per line. */
export const LINE_LIST_FIELDS = Object.freeze([
  'solutionAreas',
  'audienceCompanyTypes',
  'audienceRoles',
  'learningObjectives',
  'gistUrls',
  'programFitTags',
]);

const SPEAKER_KEYS = ['name', 'displayEmail', 'titleCompany', 'bio', 'headshotRef'];

/** An empty form: what "New entry" opens with. */
export function emptyForm() {
  const form = {
    catalogId: '',
    status: 'primary',
    sessionFormat: '',
    durations: '',
    level: '',
    tracks: [],
    suggestedTrack: '',
    acceptanceScore: '',
  };
  for (const name of TEXT_FIELDS) form[name] = '';
  for (const name of LINE_LIST_FIELDS) form[name] = '';
  form.language = 'English';
  form.technicalReferences = '';
  form.coSpeakers = '';
  form.speaker = Object.fromEntries(SPEAKER_KEYS.map((k) => [k, '']));
  return form;
}

const lines = (list) => (Array.isArray(list) ? list.join('\n') : '');

/** "Label | https://…" per line, the way references and co-speakers are typed. */
const refLines = (refs) =>
  Array.isArray(refs)
    ? refs.map((r) => (r.label ? `${r.label} | ${r.url}` : r.url)).join('\n')
    : '';
const coSpeakerLines = (list) =>
  Array.isArray(list)
    ? list
        .map((p) =>
          [p.name, p.displayEmail, p.titleCompany]
            .map((v) => v || '')
            .join(' | ')
            .replace(/( \| )+$/, '')
        )
        .join('\n')
    : '';

/** A stored entry as the form's values. */
export function formFromItem(item) {
  const form = emptyForm();
  form.catalogId = item.catalogId;
  form.status = item.status || 'primary';
  form.sessionFormat = item.sessionFormat || '';
  form.durations = (item.durations || []).join(', ');
  form.level = item.level ? String(item.level) : '';
  form.tracks = [...(item.tracks || [])];
  form.suggestedTrack = item.suggestedTrack || '';
  form.acceptanceScore =
    item.acceptanceScore === null || item.acceptanceScore === undefined
      ? ''
      : String(item.acceptanceScore);
  for (const name of TEXT_FIELDS) form[name] = item[name] || '';
  for (const name of LINE_LIST_FIELDS) form[name] = lines(item[name]);
  form.technicalReferences = refLines(item.technicalReferences);
  form.coSpeakers = coSpeakerLines(item.coSpeakers);
  form.speaker = Object.fromEntries(SPEAKER_KEYS.map((k) => [k, item.speaker?.[k] || '']));
  return form;
}

const splitLines = (text) =>
  String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/**
 * The score box as the API's value. Blank is "no score" (null). A number is
 * sent as a number. Anything else is sent as typed, so the server refuses it
 * with its own message: Number('abc') is NaN, which JSON sends as null, and
 * that would quietly clear the score instead of saying it was wrong.
 */
export function scoreFromForm(value) {
  const typed = String(value ?? '').trim();
  if (typed === '') return null;
  const n = Number(typed);
  return Number.isFinite(n) ? n : typed;
}

/** The form as the API's `fields`. The server checks every value again. */
export function payloadFromForm(form) {
  const fields = {
    status: form.status,
    sessionFormat: form.sessionFormat || null,
    durations: String(form.durations || '')
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number),
    level: form.level ? Number(form.level) : null,
    tracks: form.tracks,
    suggestedTrack: form.suggestedTrack || null,
    acceptanceScore: scoreFromForm(form.acceptanceScore),
  };
  for (const name of TEXT_FIELDS) fields[name] = form[name];
  for (const name of LINE_LIST_FIELDS) fields[name] = splitLines(form[name]);
  fields.technicalReferences = splitLines(form.technicalReferences).map((line) => {
    const [a, b] = line.split('|').map((s) => s.trim());
    return b === undefined ? { label: '', url: a } : { label: a, url: b };
  });
  fields.coSpeakers = splitLines(form.coSpeakers).map((line) => {
    const [name = '', displayEmail = '', titleCompany = ''] = line.split('|').map((s) => s.trim());
    return { name, displayEmail, titleCompany };
  });
  fields.speaker = { ...form.speaker };
  return fields;
}

/** Whether the form differs from what it was opened with. */
export const isDirty = (form, original) => JSON.stringify(form) !== JSON.stringify(original);

/** The one-line wording of a change-log entry. */
export function describeChange(entry) {
  const when = entry.at ? new Date(entry.at).toLocaleString() : '';
  const what = (entry.fields || []).join(', ');
  return `Version ${entry.version}${when ? `, ${when}` : ''}: ${what}`;
}
