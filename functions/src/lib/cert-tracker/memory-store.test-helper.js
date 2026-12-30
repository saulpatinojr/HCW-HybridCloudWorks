/**
 * An in-memory store for the Cert Tracker's tests, with Cosmos's ETag,
 * create-only and query behaviour for the queries this folder sends. Test
 * support only: nothing outside the tests imports it.
 */
import { vi } from 'vitest';
import { CERTIFICATIONS } from './live-certification.js';
import { CONTAINER } from './model.js';

export function memoryStore({ certifications = [] } = {}) {
  const docs = new Map();
  const certs = new Map(certifications.map((c) => [c.id, c]));
  const audits = [];
  let n = 0;
  const stamp = (doc) => ({ ...doc, _etag: `"etag-${++n}"` });
  const err = (code) => Object.assign(new Error(`code ${code}`), { code });
  const all = () => [...docs.values()].map((d) => structuredClone(d));
  const store = {
    docs,
    certs,
    audits,
    /** Set before a write to make the next N replaces lose a race (a write lands in between). */
    raceNext: 0,
    queryDocs: vi.fn(async (container, query, params = []) => {
      const value = (name) => params.find((p) => p.name === name)?.value;
      if (container === CERTIFICATIONS) {
        const ids = value('@ids') ?? [];
        return ids.filter((id) => certs.has(id)).map((id) => ({ id, renewalDate: certs.get(id).renewalDate ?? null }));
      }
      if (container !== CONTAINER) return [];
      if (value('@id') !== undefined) return docs.has(value('@id')) ? [structuredClone(docs.get(value('@id')))] : [];
      if (value('@open')) return all().filter((d) => value('@open').includes(d.status));
      return all();
    }),
    queryDocsPage: vi.fn(async (container, query, params = []) => {
      const value = (name) => params.find((p) => p.name === name)?.value;
      let rows = container === CONTAINER ? all() : [];
      if (value('@status')) rows = rows.filter((d) => d.status === value('@status'));
      if (value('@kind')) rows = rows.filter((d) => d.kind === value('@kind'));
      return { resources: rows, continuationToken: null, hasMoreResults: false };
    }),
    readDoc: vi.fn(async (container, id) => (container === CERTIFICATIONS && certs.has(id) ? structuredClone(certs.get(id)) : null)),
    createDoc: vi.fn(async (container, doc) => {
      if (docs.has(doc.id)) throw err(409);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    replaceDocIfMatch: vi.fn(async (container, doc) => {
      const cur = docs.get(doc.id);
      if (!cur) throw err(404);
      if (store.raceNext > 0) {
        store.raceNext -= 1;
        // Someone else's write lands first: the stored version moves on.
        docs.set(doc.id, stamp(cur));
        throw err(412);
      }
      if (cur._etag !== doc._etag) throw err(412);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    deleteDocIfMatch: vi.fn(async (container, id, etag) => {
      const cur = docs.get(id);
      if (!cur) throw err(404);
      if (cur._etag !== etag) throw err(412);
      docs.delete(id);
    }),
    upsertDoc: vi.fn(async (container, doc) => {
      audits.push(doc);
      return doc;
    }),
  };
  return store;
}
