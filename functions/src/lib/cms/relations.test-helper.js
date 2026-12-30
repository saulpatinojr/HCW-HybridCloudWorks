/**
 * What the relations tests share: an agent key's record with given
 * switches, a store over made-up rows, and made-up records. Test code only;
 * nothing in the app imports this file.
 */
import { vi } from 'vitest';
import { defaultCapabilities } from '../agent-content/keys.js';
import { BUILT_IN_DESIGNS, BUILT_IN_LABS } from './built-in-records.js';

const SITE = 'https://hybridcloudworks.com';

/**
 * A built-in design, a lab that is open and a lab that is not, read from
 * the list the server keeps (built-in-records.js) and not typed here, so a
 * lab that is renamed or opened does not break these tests. `CLOSED_LAB`
 * is a made-up row when every lab is open.
 */
export const DESIGN = BUILT_IN_DESIGNS[0];
export const OPEN_LAB = BUILT_IN_LABS.find((lab) => lab.status === 'available');
export const CLOSED_LAB = BUILT_IN_LABS.find((lab) => lab.status !== 'available') || {
  id: 'example-lab-not-in-the-list',
};
export const DESIGN_REF = Object.freeze({ source: 'designs', id: DESIGN.id });
export const OPEN_LAB_REF = Object.freeze({ source: 'labs', id: OPEN_LAB.id });
export const CLOSED_LAB_REF = Object.freeze({ source: 'labs', id: CLOSED_LAB.id });
/** What an answer says of each: its title and its page on the site. */
export const DESIGN_FACTS = Object.freeze({ title: DESIGN.title, url: `${SITE}${DESIGN.path}` });
export const OPEN_LAB_FACTS = Object.freeze({ title: OPEN_LAB.title, url: `${SITE}${OPEN_LAB.path}` });

/** A person who passed the role guard. */
export const PERSON = Object.freeze({ oid: 'person-1' });

/** One agent key's record with these switches over the defaults. */
export const keyRecord = (switches = {}) => ({
  id: 'agent_content_key:koda',
  capabilities: { ...defaultCapabilities(), ...switches },
});

export const LIVE_PIECE = Object.freeze({
  id: 'piece-live',
  title: 'Example live piece',
  Live: true,
  contentStatus: 'published',
  cloudProvider: 'Example Cloud',
  slugPageUrl: 'https://hybridcloudworks.com/azure/blog/example-live-piece',
});

export const DRAFT_PIECE = Object.freeze({
  id: 'piece-draft',
  title: 'Example draft',
  Live: false,
  contentStatus: 'drafting',
});

export const SHOWN_CERT = Object.freeze({
  id: 'cert-shown',
  name: 'Example Certification',
  display: true,
  verifyUrl: 'https://example.com/verify/shown',
});

export const HIDDEN_CERT = Object.freeze({
  id: 'cert-hidden',
  name: 'Example Hidden Certification',
  display: false,
  verifyUrl: 'https://example.com/verify/hidden',
});

export const SHOWN_TALK = Object.freeze({
  id: 'talk-shown',
  name: 'Example Talk',
  display: true,
  status: 'delivered',
  eventUrl: 'https://example.com/event',
  presentationUrl: 'https://example.com/slides',
});

export const HIDDEN_TALK = Object.freeze({
  id: 'talk-hidden',
  name: 'Example Proposed Talk',
  display: true,
  status: 'proposed',
});

export const ROWS = Object.freeze({
  content: [LIVE_PIECE, DRAFT_PIECE],
  certifications: [SHOWN_CERT, HIDDEN_CERT],
  speakerevents: [SHOWN_TALK, HIDDEN_TALK],
});

/**
 * The published lists: what the owner's Publish button last wrote. The
 * shown certification and talk are in them; the hidden ones are not (a
 * hidden talk leaves only its marker).
 */
export const SNAPSHOTS = Object.freeze({
  certifications: {
    id: 'certifications',
    items: [{ id: 'cert-shown', name: 'Example Certification', verifyUrl: 'https://example.com/verify/shown', display: true }],
  },
  speakerevents: {
    id: 'speakerevents',
    items: [
      { id: 'talk-shown', name: 'Example Talk', eventUrl: 'https://example.com/event', presentationUrl: 'https://example.com/slides', display: true },
      { id: 'talk-hidden', sessionizeId: 'example-session', display: false },
    ],
  },
});

/** One point read: an agent key's record, a published list, or a container's row by id. */
function pointRead({ rows, record, snapshots, failing }, container, id) {
  if (failing.includes(container)) throw new Error('example failure');
  if (container === 'admin_config') return record && id === record.id ? record : null;
  if (container === '_snapshots') return snapshots[id] || null;
  return (rows[container] || []).find((doc) => doc.id === id) || null;
}

/**
 * A store over made-up rows. Its queries answer a container's rows, and its
 * point read answers the agent key's record, a published list
 * (`snapshots`), or a row by id. `failing` names containers whose reads
 * throw.
 */
export function storeOf({ rows = ROWS, record = null, snapshots = SNAPSHOTS, failing = [] } = {}) {
  const held = { rows, record, snapshots, failing };
  return {
    queryDocs: vi.fn(async (container) => {
      if (failing.includes(container)) throw new Error('example failure');
      return rows[container] || [];
    }),
    readDoc: vi.fn(async (container, id) => pointRead(held, container, id)),
  };
}
