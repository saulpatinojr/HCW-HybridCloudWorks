/**
 * An in-memory Cosmos for the Doc Vault tests, with the real client's
 * conditional writes: a replace, patch or delete under a stale etag is a 412,
 * a missing document a 404, a create over an existing id a 409.
 *
 * It answers only the vault's own queries (handlers.js exports each one as a
 * constant, and this store compares the text), interpreting them in code. It
 * refuses any container but `doc_vault` and the audit container, so a handler
 * that reached for another one fails the test that made it. The one exception
 * is the daily counter of the scan and the notes routes: `incrementIf` and `createDoc` may write a
 * counter item in `tool_service_cache`, kept apart in `counters`, and nothing
 * else may touch that container.
 *
 * `fail(verb, error, { times, where })` makes the next calls of one verb throw,
 * for the paths a real store reaches only under load or when it is down.
 */
import { vi } from 'vitest';
import {
  EXPIRED_TRASH_QUERY,
  FIND_BY_KEY_QUERY,
  LIST_ACTIVE_QUERY,
  LIBRARY_DOCUMENTS_QUERY,
  LIST_TRASH_QUERY,
  VERSIONS_QUERY,
  VERSION_IDS_QUERY,
} from '../src/lib/doc-vault/handlers.js';
import { ALL_ATTACHMENTS_QUERY, ATTACHMENTS_QUERY } from '../src/lib/doc-vault/attachment-store.js';
import { DOCUMENTS_IN_FOLDER_QUERY } from '../src/lib/doc-vault/folder-store.js';
import {
  FOLDER_DOCUMENTS_QUERY,
  FOLDER_COUNT_QUERY,
  KEY_HELD_QUERY,
} from '../src/lib/doc-vault/folder-rename.js';

const AUDIT = 'admin_audit_logs';
const VAULT = 'doc_vault';
const COUNTERS = 'tool_service_cache';

export const failure = (code) => Object.assign(new Error(`store ${code}`), { code });

const isTrashed = (doc) => doc.deletedAt !== undefined && doc.deletedAt !== null;

export function vaultStore(seed = []) {
  const docs = new Map();
  const counters = new Map();
  const audit = [];
  const touched = new Set();
  const failures = [];
  let etag = 0;
  const stamp = (doc) => ({ ...structuredClone(doc), _etag: `"e${++etag}"` });
  for (const doc of seed) docs.set(doc.id, stamp(doc));

  const check = (container, verb) => {
    touched.add(container);
    const counter = container === COUNTERS && (verb === 'incrementIf' || verb === 'createDoc');
    if (container !== VAULT && container !== AUDIT && !counter) {
      throw new Error(`unexpected container ${container}`);
    }
    const at = failures.findIndex((f) => f.verb === verb && f.times > 0);
    if (at >= 0) {
      failures[at].times -= 1;
      throw failures[at].error;
    }
  };
  const param = (parameters, name) => parameters.find((p) => p.name === name)?.value;

  const run = (sql, parameters) => {
    const all = [...docs.values()].map((doc) => structuredClone(doc));
    const type = param(parameters, '@docType');
    const ofType = all.filter((doc) => doc.docType === type);
    if (sql === LIST_ACTIVE_QUERY) {
      return ofType
        .filter((doc) => !isTrashed(doc))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    }
    if (sql === LIST_TRASH_QUERY) {
      return ofType
        .filter(isTrashed)
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    }
    if (sql === FIND_BY_KEY_QUERY) {
      return ofType.filter((doc) => doc.dedupeKey === param(parameters, '@key')).slice(0, 2);
    }
    if (sql === VERSIONS_QUERY) {
      return ofType
        .filter((doc) => doc.documentId === param(parameters, '@id'))
        .sort((a, b) => b.version - a.version);
    }
    if (sql === VERSION_IDS_QUERY) {
      return ofType
        .filter((doc) => doc.documentId === param(parameters, '@id'))
        .map((doc) => ({ id: doc.id, version: doc.version }));
    }
    if (sql === ATTACHMENTS_QUERY) {
      return ofType.filter((doc) => doc.documentId === param(parameters, '@id'));
    }
    if (sql === ALL_ATTACHMENTS_QUERY) {
      return ofType.sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
    }
    if (sql === LIBRARY_DOCUMENTS_QUERY) return ofType.filter((doc) => !isTrashed(doc));
    if (sql === DOCUMENTS_IN_FOLDER_QUERY) {
      return ofType
        .filter((doc) => doc.category === param(parameters, '@category'))
        .slice(0, 1)
        .map((doc) => ({ id: doc.id }));
    }
    if (sql === FOLDER_DOCUMENTS_QUERY) {
      return ofType
        .filter((doc) => doc.category === param(parameters, '@category'))
        .slice(0, 101)
        .map((doc) => ({ id: doc.id, title: doc.title, dedupeKey: doc.dedupeKey, _etag: doc._etag }));
    }
    if (sql === FOLDER_COUNT_QUERY) {
      return [ofType.filter((doc) => doc.category === param(parameters, '@category')).length];
    }
    if (sql === KEY_HELD_QUERY) {
      return ofType
        .filter((doc) => doc.dedupeKey === param(parameters, '@key'))
        .slice(0, 1)
        .map((doc) => ({ id: doc.id }));
    }
    if (sql === EXPIRED_TRASH_QUERY) {
      return ofType
        .filter((doc) => isTrashed(doc) && doc.deletedAt < param(parameters, '@cutoff'))
        .slice(0, 20)
        .map((doc) => ({ id: doc.id, _etag: doc._etag, purging: doc.purging }));
    }
    throw new Error(`unexpected query ${sql}`);
  };

  const store = {
    docs,
    counters,
    audit,
    touched,
    get: (id) => docs.get(id) ?? null,
    /** The stored documents and earlier versions, without the id salt item. */
    documents: () => [...docs.values()].filter((doc) => doc.docType === 'document'),
    versions: () => [...docs.values()].filter((doc) => doc.docType === 'version'),
    attachments: () => [...docs.values()].filter((doc) => doc.docType === 'attachment'),
    /** Every stored document, as JSON text: for a test that looks for a string anywhere. */
    dump: () => JSON.stringify([...docs.values()]),
    fail(verb, error, { times = 1 } = {}) {
      failures.push({ verb, error, times });
    },
    queryDocs: vi.fn(async (container, sql, parameters = []) => {
      check(container, 'queryDocs');
      return run(sql, parameters);
    }),
    readDoc: vi.fn(async (container, id) => {
      check(container, 'readDoc');
      const doc = docs.get(id);
      return doc ? structuredClone(doc) : null;
    }),
    createDoc: vi.fn(async (container, doc) => {
      check(container, 'createDoc');
      if (container === COUNTERS) {
        if (counters.has(doc.id)) throw failure(409);
        counters.set(doc.id, structuredClone(doc));
        return structuredClone(doc);
      }
      if (docs.has(doc.id)) throw failure(409);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    upsertDoc: vi.fn(async (container, doc) => {
      check(container, 'upsertDoc');
      if (container === AUDIT) audit.push(structuredClone(doc));
      else docs.set(doc.id, stamp(doc));
      return doc;
    }),
    replaceDocIfMatch: vi.fn(async (container, doc) => {
      check(container, 'replaceDocIfMatch');
      const stored = docs.get(doc.id);
      if (!stored) throw failure(404);
      if (stored._etag !== doc._etag) throw failure(412);
      docs.set(doc.id, stamp(doc));
      return structuredClone(docs.get(doc.id));
    }),
    patchDoc: vi.fn(async (container, id, updates, options = {}) => {
      check(container, 'patchDoc');
      const stored = docs.get(id);
      if (!stored) throw failure(404);
      if (options.ifMatch && options.ifMatch !== stored._etag) throw failure(412);
      docs.set(id, stamp({ ...stored, ...updates }));
      return structuredClone(docs.get(id));
    }),
    /** Add 1 to a counter while it is under the limit: 404 with no counter, 412 at the limit. */
    incrementIf: vi.fn(async (container, id, { value, conditionValues }) => {
      check(container, 'incrementIf');
      const counter = container === COUNTERS ? counters.get(id) : null;
      if (!counter) throw failure(404);
      if (!(counter.count < conditionValues.limit)) throw failure(412);
      counter.count += value;
      return structuredClone(counter);
    }),
    deleteDoc: vi.fn(async (container, id) => {
      check(container, 'deleteDoc');
      if (!docs.has(id)) throw failure(404);
      docs.delete(id);
    }),
    deleteDocIfMatch: vi.fn(async (container, id, ifMatch) => {
      check(container, 'deleteDocIfMatch');
      const stored = docs.get(id);
      if (!stored) throw failure(404);
      if (stored._etag !== ifMatch) throw failure(412);
      docs.delete(id);
    }),
  };
  return store;
}

/**
 * An in-memory blob store for the Doc Vault's attached files, shaped like the
 * three blob-storage.js helpers the vault uses. It refuses any container but
 * `content` and any path outside `doc-vault/`, and an upload with
 * `overwrite: false` over an existing blob is the service's 409.
 */
export function vaultBlobs() {
  const blobs = new Map();
  const check = (container, path) => {
    if (container !== 'content') throw new Error(`unexpected blob container ${container}`);
    if (!String(path).startsWith('doc-vault/')) throw new Error('unexpected blob path');
  };
  return {
    blobs,
    uploadBlob: vi.fn(async (container, path, bytes, contentType, options = {}) => {
      check(container, path);
      if (options.overwrite === false && blobs.has(path)) {
        throw Object.assign(new Error('exists'), { statusCode: 409, code: 'BlobAlreadyExists' });
      }
      blobs.set(path, { body: Buffer.from(bytes), contentType });
      return `https://example.invalid/${container}/${path}`;
    }),
    readBlobForDelivery: vi.fn(async (container, path) => {
      check(container, path);
      const blob = blobs.get(path);
      return blob ? { body: blob.body, contentType: blob.contentType, etag: '"b1"', contentLength: blob.body.length } : null;
    }),
    headBlobForDelivery: vi.fn(async (container, path) => {
      check(container, path);
      const blob = blobs.get(path);
      return blob ? { contentType: blob.contentType, etag: '"b1"', contentLength: blob.body.length } : null;
    }),
    deleteBlob: vi.fn(async (container, path) => {
      check(container, path);
      blobs.delete(path);
    }),
  };
}
