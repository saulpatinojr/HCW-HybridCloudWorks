/**
 * Coder ids for tests. Coder's user and workspace ids are UUIDs, and the
 * visitor session broker writes nothing else into a Coder path as an id
 * (`isCoderId` in src/lib/labs/visitor-session.js, #1403), so a fixture's
 * id has to be one. `coderId(label)` turns a readable label such as `u-sess-1`
 * into the same UUID every time, so a test can still say which id it means
 * and compare two of them by their labels.
 */
import { createHash } from 'node:crypto';

/** A UUID (version 4 shaped) made from a label; the same label gives the same id. */
export function coderId(label) {
  const hex = createHash('sha256').update(`coder-id:${label}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The public id of a Coder key made from a label: ten letters and digits, the same for the same label. */
export const coderKeyId = (label) => createHash('sha256').update(`coder-key:${label}`).digest('hex').slice(0, 10);
