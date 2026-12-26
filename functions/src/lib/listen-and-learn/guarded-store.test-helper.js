/**
 * The two guarded writes for a test's in-memory store (`docs[container][id]`):
 * a create that refuses an id already there (409), and a replace that refuses
 * a document changed since it was read (412). Every write gets a new stamp.
 */
import { vi } from 'vitest';

let stamp = 0;
const refusal = (code) => Object.assign(new Error(`refused ${code}`), { code });

export function guardedWrites(docs) {
  const put = (container, doc) => {
    stamp += 1;
    docs[container] ||= {};
    docs[container][doc.id] = { ...doc, _etag: `"${stamp}"` };
    return docs[container][doc.id];
  };
  return {
    createDoc: vi.fn(async (container, doc) => {
      if (docs[container]?.[doc.id]) throw refusal(409);
      return put(container, doc);
    }),
    replaceDocIfMatch: vi.fn(async (container, doc) => {
      const stored = docs[container]?.[doc.id];
      if (!stored) throw refusal(404);
      if (stored._etag !== doc._etag) throw refusal(412);
      return put(container, doc);
    }),
  };
}
