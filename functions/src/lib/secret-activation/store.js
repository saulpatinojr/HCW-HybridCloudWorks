/**
 * store.js — the switch for "Activate now", and which keys it may touch.
 *
 * The switch has its own `admin_config` document. No document means off, and
 * so does one that says anything but `true`: the workflow is opt-in, and
 * turning it off is one write that restores nothing and deletes nothing.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

export const ACTIVATION_CONFIG_ID = 'secret_activation';
const CONTAINER = 'admin_config';
const PK = { partitionKey: ADMIN_CONFIG_PARTITION };

const UNCHECKED_PAIR =
  'This is half of a pair, and the site has no way to check the two together. It goes live when the server next restarts.';

/**
 * Keys this workflow leaves alone, with the reason the page shows.
 *
 * The first two are read once, when a worker builds its visitor check
 * (auth/client-identity.js), so changing them in a running worker would be
 * reported and not be true. The origin secret must also change in Cloudflare
 * at the same moment, or every public form is refused.
 *
 * The other four are two pairs that no check here can judge. Half of a pair
 * never works, and nothing could say whether the two saved halves belong
 * together, so the site does not guess.
 */
export const NOT_ACTIVATABLE = Object.freeze({
  'CF-ORIGIN-SECRET':
    'The server reads this once, when it starts, and Cloudflare must change at the same moment. It goes live when the server next restarts.',
  'CLIENT-IP-SALT': 'The server reads this once, when it starts. It goes live when the server next restarts.',
  'AWS-ACCESS-KEY-ID': UNCHECKED_PAIR,
  'AWS-SECRET-ACCESS-KEY': UNCHECKED_PAIR,
  'PLAUD-EMBEDDED-CLIENT-ID': UNCHECKED_PAIR,
  'PLAUD-EMBEDDED-API-KEY': UNCHECKED_PAIR,
});

const readDoc = (store) => store.readDoc(CONTAINER, ACTIVATION_CONFIG_ID, ADMIN_CONFIG_PARTITION);

const present = (doc) => ({
  enabled: doc?.enabled === true,
  updatedAt: typeof doc?.updatedAt === 'string' ? doc.updatedAt : null,
});

export async function readActivationSwitch(store) {
  return present(await readDoc(store));
}

/** Set the switch under its ETag. Resolves to `{ before, after }`. */
export async function writeActivationSwitch(store, { enabled, actor, nowIso }) {
  const current = await readDoc(store);
  const next = {
    id: ACTIVATION_CONFIG_ID,
    configScope: ADMIN_CONFIG_PARTITION,
    enabled,
    updatedAt: nowIso,
    updatedBy: actor,
  };
  if (current) await store.replaceDocIfMatch(CONTAINER, { ...next, _etag: current._etag }, PK);
  else await store.createDoc(CONTAINER, next);
  return { before: present(current), after: present(next) };
}
