/**
 * session-catalog/model.js — what one Session Catalog entry is (#2161).
 *
 * The Session Catalog is the owner's private list of talks they can propose
 * to a conference: the speaking counterpart of the Speaking Page, which
 * tracks the events. Each entry holds everything a call for papers (CFP, a
 * conference's form for proposing a talk) usually asks for, so the owner can
 * copy it field by field into any form.
 *
 * NOTHING HERE IS PUBLIC. No public route reads the `session_catalog`
 * container and no snapshot publishes it (a test holds that). Three fields
 * are internal even inside the admin portal: they are the owner's editorial
 * notes and are never meant for a form or a committee. They are listed in
 * INTERNAL_FIELDS, so the page can mark them and a test can look for them.
 *
 * THE ID IS THE SLUG. `catalogId` is chosen when the entry is made (lower
 * case letters, digits and hyphens) and is the document id, so it cannot
 * change afterwards; a different slug is a new entry.
 *
 * VERSIONS. An entry starts at version 1. A save that changes at least one
 * field adds one to the version and appends a change-log line naming the
 * fields that changed (names only, never their values). A save that changes
 * nothing writes nothing. The newest MAX_CHANGE_LOG lines are kept.
 */
import { AuthoredError } from '../http/error-response.js';
import { FORMATS, LEVELS, SHORT_750_MAX, STATUSES, TRACKS } from './lists.js';
import { countStatuses, toProfileView } from './profile.js';

export const CONTAINER = 'session_catalog';

/**
 * The lowest role that reads or writes the catalog: super_admin, the owner's
 * own role. The catalog holds the owner's private reviewer notes and scores,
 * so it is the owner's alone (PR #2164 review), not every editor's. The
 * browser's copy is CATALOG_MIN_ROLE in
 * frontend/src/pages/admin/sessionCatalog/catalogModel.js and the Session
 * Catalog row of frontend/src/config/adminNav.js; lists-mirror.test.js holds
 * the first to this value.
 */
export const CATALOG_ROLE = 'super_admin';

export {
  FORMATS,
  INTERNAL_FIELDS,
  LEVELS,
  SHORT_750_MAX,
  STATUSES,
  TRACKS,
} from './lists.js';
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const MAX_CHANGE_LOG = 100;
export const MAX_LIST = 50;

const SHORT_TEXT = 300;
const MEDIUM_TEXT = 4000;
const LONG_TEXT = 20000;
const URL_MAX = 2048;

const fail = (message) => {
  throw new AuthoredError(message);
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function text(value, name, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail(`${name} must be text.`);
  const trimmed = value.replace(/\r\n/g, '\n').trim();
  if (trimmed.length > max) fail(`${name} is longer than ${max} characters.`);
  return trimmed;
}

function url(value, name) {
  const s = text(value, name, URL_MAX);
  if (!s) return '';
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    fail(`${name} must be a whole web address starting with https:// or http://.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    fail(`${name} must be a whole web address starting with https:// or http://.`);
  }
  return s;
}

function list(value, name, item) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(`${name} must be a list.`);
  if (value.length > MAX_LIST) fail(`${name} holds more than ${MAX_LIST} items.`);
  return value.map((v, i) => item(v, `${name} item ${i + 1}`)).filter((v) => v !== '' && v !== null);
}

const textList = (value, name, max = SHORT_TEXT) => list(value, name, (v, n) => text(v, n, max));
const urlList = (value, name) => list(value, name, url);

function link(value, name) {
  if (!isPlainObject(value)) fail(`${name} must be a label and a link.`);
  const label = text(value.label, `${name} label`, SHORT_TEXT);
  const href = url(value.url, `${name} link`);
  if (!label && !href) return null;
  if (!href) fail(`${name} needs a link.`);
  return { label, url: href };
}

function person(value, name, { withBio }) {
  const v = isPlainObject(value) ? value : {};
  if (value !== undefined && value !== null && !isPlainObject(value)) fail(`${name} must be a set of fields.`);
  const email = text(v.displayEmail, `${name} display email`, SHORT_TEXT);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(`${name} display email is not an email address.`);
  const out = {
    name: text(v.name, `${name} name`, SHORT_TEXT),
    displayEmail: email,
    titleCompany: text(v.titleCompany, `${name} title and company`, SHORT_TEXT),
  };
  if (withBio) {
    out.bio = text(v.bio, `${name} bio`, MEDIUM_TEXT);
    out.headshotRef = text(v.headshotRef, `${name} headshot`, URL_MAX);
  }
  return out;
}

function oneOf(value, name, allowed, { optional = false } = {}) {
  if ((value === undefined || value === null || value === '') && optional) return null;
  if (!allowed.includes(value)) fail(`${name} must be one of: ${allowed.join(', ')}.`);
  return value;
}

/**
 * A JSON number, or a non-empty string a form sent. Anything else (a boolean,
 * an array, an object) is NaN, because Number() would read true as 1 and [50] as 50.
 */
const asNumber = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);

function score(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = asNumber(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) fail('Acceptance score must be a number from 0 to 100.');
  return Math.round(n * 10) / 10;
}

function durations(value) {
  return list(value, 'Durations', (v, n) => {
    const d = asNumber(v);
    if (!Number.isInteger(d) || d < 1 || d > 600) fail(`${n} must be a whole number of minutes from 1 to 600.`);
    return d;
  });
}

/**
 * The editable fields, each with its check. The order here is the order the
 * change log names them in. `catalogId` is not here: it is the id, set once.
 */
const FIELD_CHECKS = Object.freeze({
  status: (v) => oneOf(v ?? 'primary', 'Status', STATUSES),
  title: (v) => text(v, 'Title', SHORT_TEXT),
  titleRationale: (v) => text(v, 'Title rationale', MEDIUM_TEXT),
  acceptanceScore: score,
  sessionFormat: (v) => oneOf(v, 'Session format', FORMATS, { optional: true }),
  durations,
  level: (v) => (v === undefined || v === null || v === '' ? null : oneOf(asNumber(v), 'Level', LEVELS)),
  tracks: (v) => list(v, 'Tracks', (t, n) => oneOf(t, n, TRACKS)),
  suggestedTrack: (v) => oneOf(v, 'Suggested track', TRACKS, { optional: true }),
  solutionAreas: (v) => textList(v, 'Solution areas'),
  audienceCompanyTypes: (v) => textList(v, 'Audience company types'),
  audienceRoles: (v) => textList(v, 'Audience roles'),
  prerequisites: (v) => text(v, 'Prerequisites', MEDIUM_TEXT),
  language: (v) => text(v, 'Language', SHORT_TEXT),
  shortDescription: (v) => text(v, 'Short description', MEDIUM_TEXT),
  shortDescription750: (v) => text(v, 'Short description (750)', SHORT_750_MAX),
  abstract: (v) => text(v, 'Full description', LONG_TEXT),
  learningObjectives: (v) => textList(v, 'Learning objectives', MEDIUM_TEXT),
  demoDescription: (v) => text(v, 'Demo description', MEDIUM_TEXT),
  attendeeTakeaway: (v) => text(v, 'Attendee takeaway', MEDIUM_TEXT),
  takeawayMaterials: (v) => text(v, 'Takeaway materials', MEDIUM_TEXT),
  committeeNote: (v) => text(v, 'Note for the program committee', MEDIUM_TEXT),
  technicalReferences: (v) => list(v, 'Technical references', link),
  labRepoUrl: (v) => url(v, 'Lab repository link'),
  gistUrls: (v) => urlList(v, 'Gist links'),
  slidesUrl: (v) => url(v, 'Slides link'),
  demoUrl: (v) => url(v, 'Demo link'),
  organizerNote: (v) => text(v, 'Note to organizers', MEDIUM_TEXT),
  speaker: (v) => person(v, 'Speaker', { withBio: true }),
  coSpeakers: (v) =>
    list(v, 'Co-speakers', (p, n) => {
      const out = person(p, n, { withBio: false });
      return out.name || out.displayEmail || out.titleCompany ? out : null;
    }),
  reviewerNotes: (v) => text(v, 'Reviewer notes', LONG_TEXT),
  bestProgramFit: (v) => text(v, 'Best program fit', MEDIUM_TEXT),
  programFitTags: (v) => textList(v, 'Program fit tags', 80),
});

export const FIELDS = Object.freeze(Object.keys(FIELD_CHECKS));

/** The fields of a request, checked and tidied; throws an AuthoredError with a sentence. */
export function validateFields(input) {
  if (!isPlainObject(input)) fail('fields must be a set of fields.');
  const out = {};
  for (const name of FIELDS) out[name] = FIELD_CHECKS[name](input[name]);
  if (!out.title) fail('Title is required.');
  if (out.suggestedTrack && !out.tracks.includes(out.suggestedTrack)) {
    fail('Suggested track must be one of the tracks chosen.');
  }
  return out;
}

/** The slug of a new entry, checked; throws an AuthoredError with a sentence. */
export function validateCatalogId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!SLUG_PATTERN.test(id)) {
    fail('Catalog id must be 1 to 80 lower-case letters, digits and hyphens, not starting or ending with a hyphen.');
  }
  return id;
}

/** The names of the fields whose stored values differ, in FIELDS order. */
export function changedFields(before, after) {
  return FIELDS.filter((name) => JSON.stringify(before?.[name] ?? null) !== JSON.stringify(after?.[name] ?? null));
}

const actorOf = (user) => (user?.oid || user?.sub || null);

/** A new stored entry at version 1. */
export function newEntry({ catalogId, fields, user, nowIso }) {
  return {
    id: catalogId,
    catalogId,
    ...fields,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actorOf(user),
    updatedBy: actorOf(user),
    changeLog: [{ version: 1, at: nowIso, by: actorOf(user), fields: ['created'] }],
  };
}

/**
 * The stored entry with `patch` written over it, one more version and a
 * change-log line naming `changed` (names only, never values).
 */
export function withChange({ current, patch, changed, user, nowIso }) {
  const version = (Number(current.version) || 1) + 1;
  const log = Array.isArray(current.changeLog) ? current.changeLog : [];
  return {
    ...current,
    ...patch,
    version,
    updatedAt: nowIso,
    updatedBy: actorOf(user),
    changeLog: [...log, { version, at: nowIso, by: actorOf(user), fields: changed }].slice(-MAX_CHANGE_LOG),
  };
}

/**
 * The next stored entry, or null when the save changes nothing. A stored
 * `profile` is not one of FIELDS, so it is carried through untouched.
 */
export function nextEntry({ current, fields, user, nowIso }) {
  const changed = changedFields(current, fields);
  if (changed.length === 0) return null;
  return withChange({ current, patch: fields, changed, user, nowIso });
}

/**
 * The next stored entry with a new profile, or null when the profile is the
 * same as the stored one. The change-log line names `profile` only.
 */
export function nextProfileEntry({ current, profile, user, nowIso }) {
  if (JSON.stringify(current.profile ?? null) === JSON.stringify(profile)) return null;
  return withChange({ current, patch: { profile }, changed: ['profile'], user, nowIso });
}

/** An entry as the admin page reads it: the stored fields, the counts, and the etag. */
export function toView(doc) {
  const view = { catalogId: doc.id, etag: doc._etag ?? null };
  for (const name of FIELDS) view[name] = doc[name] ?? FIELD_CHECKS[name](undefined);
  return {
    ...view,
    shortDescriptionChars: view.shortDescription.length,
    shortDescription750Chars: view.shortDescription750.length,
    version: doc.version ?? 1,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
    changeLog: Array.isArray(doc.changeLog) ? doc.changeLog : [],
    // Additive (#2451): an entry with no stored profile has no `profile` key at all.
    ...(doc.profile ? { profile: toProfileView(doc.profile) } : {}),
  };
}

/** One row of the list: enough to find an entry, none of its long text. */
export function toSummary(doc) {
  return {
    catalogId: doc.id,
    title: doc.title ?? '',
    status: doc.status ?? 'primary',
    sessionFormat: doc.sessionFormat ?? null,
    level: doc.level ?? null,
    durations: Array.isArray(doc.durations) ? doc.durations : [],
    tracks: Array.isArray(doc.tracks) ? doc.tracks : [],
    version: doc.version ?? 1,
    updatedAt: doc.updatedAt ?? null,
    ...profileSummary(doc),
  };
}

/**
 * The profile's part of a list row (#2451): the year and the tracker counted
 * by status, under one `profile` key that an entry with no profile does not
 * have. Read from the list query's columns (hasProfile, yearCreated,
 * trackerStatuses), or from a whole stored entry.
 */
function profileSummary(doc) {
  const has = doc.hasProfile ?? Boolean(doc.profile);
  if (!has) return {};
  const year = doc.yearCreated ?? doc.profile?.yearCreated;
  const statuses = doc.trackerStatuses ?? (Array.isArray(doc.profile?.tracker) ? doc.profile.tracker.map((r) => r?.status) : []);
  return {
    profile: {
      yearCreated: Number.isInteger(year) ? year : null,
      tracker: countStatuses(statuses),
    },
  };
}
