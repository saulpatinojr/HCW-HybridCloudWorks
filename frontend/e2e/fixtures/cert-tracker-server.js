/**
 * The Cert tracker's own server code, answering a browser test from memory
 * (#2436, T5a).
 *
 * The routes the page calls are the real ones (functions/src/lib/cert-tracker),
 * run here over a small store, so a test follows a record through every rule
 * the server has: which status may follow which, what a pass writes, and that
 * a pass never shows a certification. Only the database and the sign-in check
 * are stood in for. Every record in a test is made up.
 */
import { createCertTrackerHandlers } from '../../../functions/src/lib/cert-tracker/handlers.js';

const failure = (code) => Object.assign(new Error(`code ${code}`), { code });

/** A store with three containers, version stamps, and the few queries the tracker sends. */
function memoryStore() {
  // `admin_config` holds the exams of the Dates tab, which Move it here reads.
  const containers = {
    cert_tracker: new Map(),
    certifications: new Map(),
    admin_config: new Map(),
  };
  let stamps = 0;
  /** Every container written to, known here or not, so a write to a public one cannot pass unseen. */
  const written = new Set();
  const keep = (name, doc) => {
    written.add(name);
    containers[name]?.set(doc.id, structuredClone({ ...doc, _etag: `"${(stamps += 1)}"` }));
    return structuredClone(containers[name]?.get(doc.id) ?? doc);
  };
  const rows = (name, params) => {
    const value = (key) => params.find(({ name: at }) => at === key)?.value;
    const lower = (text) => String(text ?? '').toLowerCase();
    return [...containers[name].values()]
      .filter((doc) => !value('@id') || doc.id === value('@id'))
      .filter((doc) => !value('@ids') || value('@ids').includes(doc.id))
      .filter((doc) => !value('@code') || lower(doc.code) === value('@code'))
      .filter((doc) => !value('@type') || doc.docType === value('@type'))
      .filter((doc) => !value('@open') || value('@open').includes(doc.status))
      .map((doc) => structuredClone(doc));
  };
  const ifMatch = (name, id, etag) => {
    const stored = containers[name].get(id);
    if (!stored) throw failure(404);
    if (etag && stored._etag !== etag) throw failure(412);
    return stored;
  };
  return {
    containers,
    written,
    queryDocs: async (name, _query, params = []) => rows(name, params),
    queryDocsPage: async (name, _query, params = []) => ({ resources: rows(name, params) }),
    readDoc: async (name, id) => structuredClone(containers[name].get(id) ?? null),
    createDoc: async (name, doc) => {
      if (containers[name].has(doc.id)) throw failure(409);
      return keep(name, doc);
    },
    upsertDoc: async (name, doc) => keep(name, doc),
    patchDoc: async (name, id, updates, { ifMatch: etag } = {}) =>
      keep(name, { ...ifMatch(name, id, etag), ...updates }),
    replaceDocIfMatch: async (name, doc) => {
      ifMatch(name, doc.id, doc._etag);
      return keep(name, doc);
    },
    deleteDocIfMatch: async (name, id, etag) => {
      ifMatch(name, id, etag);
      written.add(name);
      containers[name].delete(id);
    },
  };
}

/** Which handler answers a method and path, as cert-tracker-http.js registers them. */
const ROUTES = [
  ['GET', /^$/, 'list'],
  ['POST', /^$/, 'create'],
  ['GET', /^deadlines$/, 'deadlines'],
  ['GET', /^exams-to-move$/, 'examsToMove'],
  ['POST', /^exams-to-move$/, 'moveExam'],
  ['GET', /^(?<id>[^/]+)$/, 'get'],
  ['PUT', /^(?<id>[^/]+)$/, 'update'],
  ['DELETE', /^(?<id>[^/]+)$/, 'remove'],
  ['POST', /^(?<id>[^/]+)\/(?<action>pass|fail)$/, null],
  ['POST', /^(?<id>[^/]+)\/sparks$/, 'addSpark'],
  ['PUT', /^(?<id>[^/]+)\/sparks\/(?<sparkId>[^/]+)$/, 'keepSparkNote'],
  ['DELETE', /^(?<id>[^/]+)\/sparks\/(?<sparkId>[^/]+)$/, 'removeSpark'],
  ['POST', /^(?<id>[^/]+)\/vouchers\/(?<voucherId>[^/]+)\/checked$/, 'portalChecked'],
];

const PREFIX = /^\/api\/cms\/cert-tracker\/?/;

/** The answer of the tracker's server to one request: `{ status, headers, body }`. */
async function answer(handlers, { method, url, body }) {
  const at = new URL(url);
  const path = at.pathname.replace(PREFIX, '');
  for (const [verb, pattern, name] of ROUTES) {
    const found = verb === method && pattern.exec(path);
    if (!found) continue;
    const params = { ...found.groups };
    const request = {
      method,
      params,
      query: at.searchParams,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => body || '{}',
      json: async () => JSON.parse(body || '{}'),
    };
    const log = { log() {}, warn() {}, error() {} };
    return handlers[name ?? params.action](request, log);
  }
  return { status: 404, headers: {}, body: JSON.stringify({ error: 'Not found' }) };
}

/**
 * The tracker's server over a store of its own. `now` is the day it lives in.
 *
 * @returns {{ records: Function, certifications: Function, written: Function, answer: Function, install: Function }}
 */
export function certTrackerServer({ now }) {
  const store = memoryStore();
  const guard = { requireRole: async () => ({ user: { oid: 'e2e-owner' } }) };
  const handlers = createCertTrackerHandlers({ guard, store, now: () => new Date(now) });
  return {
    records: () => [...store.containers.cert_tracker.values()],
    certifications: () => [...store.containers.certifications.values()],
    /** The names of the containers anything was written to, in order of the alphabet. */
    written: () => [...store.written].sort(),
    datesTabExams: () => [...store.containers.admin_config.values()],
    /** Put a booked exam on the Dates tab, as that page would have saved it. */
    addDatesTabExam: (doc) => store.createDoc('admin_config', { docType: 'cert_exam', ...doc }),
    answer: (request) => answer(handlers, request),
    /** Answer the page's tracker calls. Call it after the identity fixture is in place: the last route wins. */
    async install(page) {
      await page.route(
        (url) => PREFIX.test(url.pathname),
        async (route) => {
          const request = route.request();
          const { status, headers, body } = await answer(handlers, {
            method: request.method(),
            url: request.url(),
            body: request.postData(),
          });
          await route.fulfill({
            status,
            headers: { 'content-type': 'application/json', ...headers },
            body,
          });
        }
      );
    },
  };
}
