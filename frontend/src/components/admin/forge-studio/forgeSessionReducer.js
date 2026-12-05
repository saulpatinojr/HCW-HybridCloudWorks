/**
 * The Forge Studio session's state and every transition over it (ADR 0033
 * §7 slice 2), pure. useForgeSession dispatches these; the server calls
 * live in forgeJobs.js and the operations that sequence both in
 * forgeSessionActions.js, so each of the three can be read and tested on
 * its own.
 */
import { EMPTY_BRIEF, MODE_ORIGINS, bodyOf, titleOf } from './brief';

export const INITIAL = Object.freeze({
  title: '',
  brief: { ...EMPTY_BRIEF },
  contentId: '',
  doc: null,
  text: { title: '', summary: '', body: '' },
  loading: false,
  job: null,
  busy: null, // 'create' | 'generate' | 'assist' | 'save' | 'send' | null
  assistResult: null, // { action, label, result, provider, model }; `assist` is the call
  error: null,
  conflict: false,
  notice: null,
  // What the start (or the last document shown) put in the title and brief,
  // so a change the owner made since can be told apart from the seed.
  seed: Object.freeze({ title: '', brief: EMPTY_BRIEF }),
  // The document the address asked for, while it is not the one on screen:
  // { id, status: 'loading' | 'failed' | 'held', reason?: 'unsaved' | 'busy' }.
  opening: null,
});

/** The session as it begins, on the document `?contentId=` names if any. */
export const initialState = (contentId = '') => ({ ...INITIAL, contentId: contentId || '' });

/** The editable text of a document: the three fields the Studio writes. */
export function textOf(doc) {
  return {
    title: titleOf(doc),
    summary: String(doc?.Summary ?? doc?.summary ?? ''),
    body: bodyOf(doc),
  };
}

/** Has the text on screen moved away from the document as last read? */
export function isDirty(state) {
  if (!state.doc) return false;
  const current = textOf(state.doc);
  const { text } = state;
  return (
    current.title !== text.title || current.summary !== text.summary || current.body !== text.body
  );
}

/** Two briefs hold the same values, field by field (every field is a string). */
function sameBrief(a = {}, b = {}) {
  const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...fields].every((field) => String(a[field] ?? '') === String(b[field] ?? ''));
}

/**
 * Is there anything on screen a replacement would throw away that Save
 * could keep? With a document open, that is its edited title, summary or
 * body: Save writes only those three, so a brief changed on an open document
 * cannot be saved and does not hold another document back (#2064). Before
 * any document exists, it is a title or brief field (a typed one, or a
 * changed choice such as the kind, the idea origin, the channel or the
 * format) that differs from what the start put there.
 */
export function hasUnsavedWork(state) {
  if (state.doc) return isDirty(state);
  const seed = state.seed || INITIAL.seed;
  return state.title !== seed.title || !sameBrief(state.brief, seed.brief);
}

/** A fresh brief seeded for a start mode; the idea origin follows the mode. */
const seededBrief = (mode, extras) => ({
  ...EMPTY_BRIEF,
  mode,
  ideaOrigin: MODE_ORIGINS[mode] || 'manual',
  ...extras,
});

/** The document after a save: the text that was sent, under the new ETag. */
const savedDoc = (doc, text, { etag, activity }) => ({
  ...doc,
  _etag: etag || doc._etag,
  Title: text.title,
  Summary: text.summary,
  content: text.body,
  blogDraft: text.body,
  activity: activity || doc.activity,
});

const withActivity = (doc, entry) =>
  doc ? { ...doc, activity: [...(doc.activity || []), entry] } : doc;

/** One transition per action type; each takes the state and the action. */
const TRANSITIONS = Object.freeze({
  start: (state, { mode, title = '', briefExtras = {} }) => {
    const brief = seededBrief(mode, briefExtras);
    return { ...INITIAL, title, brief, seed: { title, brief } };
  },
  reset: () => ({ ...INITIAL }),
  showDoc: (state, { doc }) => ({
    ...state,
    doc,
    contentId: doc?.id || '',
    text: textOf(doc),
    conflict: false,
    // Another document on screen: the title and brief as they stand become the
    // new starting point. A reload of the same one keeps the old starting
    // point, so a brief changed and not yet saved still counts as changed.
    seed:
      doc?.id && doc.id === state.doc?.id ? state.seed : { title: state.title, brief: state.brief },
    // Waiting for this document is over; waiting for another one is not.
    opening: state.opening?.id === doc?.id ? null : state.opening,
  }),
  /** The brief (and title) as they were sent in a save: the new starting point. */
  briefSaved: (state, { title, brief }) => ({ ...state, seed: { title, brief } }),
  opening: (state, { opening }) => ({ ...state, opening }),
  setTitle: (state, { title }) => ({ ...state, title }),
  setBrief: (state, { field, value }) => ({ ...state, brief: { ...state.brief, [field]: value } }),
  setBriefFields: (state, { fields }) => ({ ...state, brief: { ...state.brief, ...fields } }),
  setText: (state, { field, value }) => ({ ...state, text: { ...state.text, [field]: value } }),
  loadStart: (state) => ({ ...state, loading: true, error: null }),
  loadEnd: (state) => ({ ...state, loading: false }),
  /** An operation begins: it owns `busy`, and the messages clear (the notice too unless kept). */
  begin: (state, { busy, job = state.job, keepNotice = false }) => ({
    ...state,
    busy,
    job,
    error: null,
    notice: keepNotice ? state.notice : null,
  }),
  end: (state) => ({ ...state, busy: null }),
  failed: (state, { error, job = state.job, conflict = state.conflict }) => ({
    ...state,
    error,
    job,
    conflict,
  }),
  notice: (state, { notice }) => ({ ...state, notice }),
  job: (state, { job }) => ({ ...state, job }),
  assisted: (state, { result, activity }) => ({
    ...state,
    assistResult: result,
    doc: withActivity(state.doc, activity),
  }),
  saved: (state, action) => ({
    ...state,
    // The text the save sent, not the text on screen now: what was typed
    // while the save was out is not on the server, so it still counts as
    // unsaved.
    doc: savedDoc(state.doc, action.text || state.text, action),
    notice: 'Saved.',
    conflict: false,
  }),
  clearMessages: (state) => ({ ...state, error: null, notice: null }),
  clearAssist: (state) => ({ ...state, assistResult: null }),
});

export function forgeSessionReducer(state, action) {
  const transition = TRANSITIONS[action.type];
  return transition ? transition(state, action) : state;
}
