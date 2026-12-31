/**
 * An in-memory store for the Cert Tracker's tests, with Cosmos's ETag,
 * create-only and query behaviour for the queries this folder sends. Test
 * support only: nothing outside the tests imports it.
 */
import { vi } from 'vitest';
import { CERTIFICATIONS } from './live-certification.js';
import { CONTAINER } from './model.js';

const err = (code) => Object.assign(new Error(`code ${code}`), { code });
const paramReader = (params) => (name) => params.find((p) => p.name === name)?.value;

// Each answer below is its own small function, so the store itself stays a
// plain list of methods.
function certificationRows(state, value) {
  const code = value('@code');
  if (code !== undefined) {
    const same = (v) => typeof v === 'string' && v.trim().toLowerCase() === code;
    return [...state.certs.values()].filter((c) => same(c.code) || same(c.Code)).map((c) => structuredClone(c));
  }
  const ids = value('@ids') ?? [];
  return ids
    .filter((id) => state.certs.has(id))
    .map((id) => ({ id, renewalDate: state.certs.get(id).renewalDate ?? null }));
}

function trackerRows(state, value) {
  const id = value('@id');
  if (id !== undefined) return state.docs.has(id) ? [structuredClone(state.docs.get(id))] : [];
  const open = value('@open');
  if (open) return state.all().filter((d) => open.includes(d.status));
  return state.all();
}

function queryDocs(state, container, params) {
  const value = paramReader(params);
  if (container === CERTIFICATIONS) return certificationRows(state, value);
  if (container === CONTAINER) return trackerRows(state, value);
  if (container === 'admin_config') return structuredClone(state.plans.filter(({ docType }) => docType === value('@type')));
  return [];
}

function readById(state, container, id) {
  const found = container === CERTIFICATIONS ? state.certs.get(id) : state.plans.find((plan) => container === 'admin_config' && plan.id === id);
  return found ? structuredClone(found) : null;
}

function queryDocsPage(state, container, params) {
  const value = paramReader(params);
  let rows = container === CONTAINER ? state.all() : [];
  if (value('@status')) rows = rows.filter((d) => d.status === value('@status'));
  if (value('@kind')) rows = rows.filter((d) => d.kind === value('@kind'));
  return { resources: rows, continuationToken: null, hasMoreResults: false };
}

function replaceIfMatch(state, store, doc) {
  const cur = state.docs.get(doc.id);
  if (!cur) throw err(404);
  if (store.raceNext > 0) {
    store.raceNext -= 1;
    // Someone else's write lands first: the stored version moves on.
    state.docs.set(doc.id, state.stamp(cur));
    throw err(412);
  }
  if (cur._etag !== doc._etag) throw err(412);
  state.docs.set(doc.id, state.stamp(doc));
  return structuredClone(state.docs.get(doc.id));
}

function createOnly(state, doc) {
  if (state.docs.has(doc.id)) throw err(409);
  state.docs.set(doc.id, state.stamp(doc));
  return structuredClone(state.docs.get(doc.id));
}

function deleteIfMatch(state, id, etag) {
  const cur = state.docs.get(id);
  if (!cur) throw err(404);
  if (cur._etag !== etag) throw err(412);
  state.docs.delete(id);
}

/** A write to Certifications by its own save code; anything else upserted is an audit row. */
function upsert(state, audits, container, doc) {
  if (container === CERTIFICATIONS) state.certs.set(doc.id, state.stamp(doc));
  else audits.push(doc);
  return structuredClone(doc);
}

function patch(state, container, id, updates, { ifMatch } = {}) {
  const cur = container === CERTIFICATIONS ? state.certs.get(id) : null;
  if (!cur) throw err(404);
  if (ifMatch && cur._etag !== ifMatch) throw err(412);
  state.certs.set(id, state.stamp({ ...cur, ...updates }));
  return structuredClone(state.certs.get(id));
}

/** `plans`: the exams and vouchers of the Dates tab (lib/cert-plans), read only. */
export function memoryStore({ certifications = [], plans = [] } = {}) {
  const docs = new Map();
  const certs = new Map(certifications.map((c) => [c.id, c]));
  const audits = [];
  let n = 0;
  const state = {
    docs,
    certs,
    plans,
    stamp: (doc) => ({ ...doc, _etag: `"etag-${++n}"` }),
    all: () => [...docs.values()].map((d) => structuredClone(d)),
  };
  const store = {
    docs,
    certs,
    plans,
    audits,
    /** Set before a write to make the next N replaces lose a race (a write lands in between). */
    raceNext: 0,
    queryDocs: vi.fn(async (container, query, params = []) => queryDocs(state, container, params)),
    queryDocsPage: vi.fn(async (container, query, params = []) => queryDocsPage(state, container, params)),
    readDoc: vi.fn(async (container, id) => readById(state, container, id)),
    createDoc: vi.fn(async (container, doc) => createOnly(state, doc)),
    replaceDocIfMatch: vi.fn(async (container, doc) => replaceIfMatch(state, store, doc)),
    deleteDocIfMatch: vi.fn(async (container, id, etag) => deleteIfMatch(state, id, etag)),
    upsertDoc: vi.fn(async (container, doc) => upsert(state, audits, container, doc)),
    patchDoc: vi.fn(async (container, id, updates, options) => patch(state, container, id, updates, options)),
  };
  return store;
}
