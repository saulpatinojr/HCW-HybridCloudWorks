/**
 * Speaking email intake (#2163): the browser's side of the sender list.
 *
 * The server (functions/src/lib/speaking-intake) keeps the list in one
 * admin_config document and decides who may create speaking records by
 * email. This file only calls its four routes. Admin-only.
 */
import { getJSON, sendJSON } from '@/lib/api';

export const SENDERS_ROUTE = 'cms/speaking-intake/senders';

/** The two kinds of entry, with the words the card shows. */
export const SENDER_KINDS = Object.freeze([
  { id: 'email', label: 'One address', placeholder: 'organizer@example.net' },
  { id: 'domain', label: 'A whole domain', placeholder: 'example.net' },
]);

const senderOf = (body) => {
  if (!body?.sender || typeof body.sender.id !== 'string') {
    throw new Error('The sender list answer was not in the expected shape.');
  }
  return body.sender;
};

/** Every sender on the list. Throws when the answer is not the server's shape. */
export async function fetchSenders() {
  const body = await getJSON(SENDERS_ROUTE);
  if (!body || !Array.isArray(body.senders)) {
    throw new Error('The sender list answer was not in the expected shape.');
  }
  return body.senders;
}

/** @returns {Promise<object>} the sender as saved (the existing one when already listed) */
export const addSender = async ({ kind, value, note }) =>
  senderOf(await sendJSON(SENDERS_ROUTE, 'POST', { kind, value, ...(note ? { note } : {}) }));

/** @returns {Promise<object>} the sender as saved */
export const updateSender = async (id, changes) =>
  senderOf(await sendJSON(`${SENDERS_ROUTE}/${encodeURIComponent(id)}`, 'PATCH', changes));

export const removeSender = (id) =>
  sendJSON(`${SENDERS_ROUTE}/${encodeURIComponent(id)}`, 'DELETE');
