/**
 * Speaking email intake (#2163): the browser's side of the sender list.
 *
 * The server (functions/src/lib/speaking-intake) keeps the list in one
 * admin_config document and decides who may create speaking records by
 * email. This file only calls its routes. Admin-only.
 */
import { getJSON, sendJSON } from '@/lib/api';

export const SENDERS_ROUTE = 'cms/speaking-intake/senders';
export const SETTINGS_ROUTE = 'cms/speaking-intake/settings';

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

/**
 * Every sender on the list, and whether receipts are on. `sendReceipts` is
 * null when the server is older than the receipt switch, so the card can
 * leave the switch out rather than show a wrong state. Throws when the
 * answer is not the server's shape.
 */
export async function fetchIntakeConfig() {
  const body = await getJSON(SENDERS_ROUTE);
  if (!body || !Array.isArray(body.senders)) {
    throw new Error('The sender list answer was not in the expected shape.');
  }
  return {
    senders: body.senders,
    sendReceipts: typeof body.sendReceipts === 'boolean' ? body.sendReceipts : null,
  };
}

/** Turn receipts on or off. @returns {Promise<boolean>} the saved value */
export async function saveSendReceipts(sendReceipts) {
  const body = await sendJSON(SETTINGS_ROUTE, 'PATCH', { sendReceipts });
  if (typeof body?.sendReceipts !== 'boolean') {
    throw new Error('The settings answer was not in the expected shape.');
  }
  return body.sendReceipts;
}

/** @returns {Promise<object>} the sender as saved (the existing one when already listed) */
export const addSender = async ({ kind, value, note }) =>
  senderOf(await sendJSON(SENDERS_ROUTE, 'POST', { kind, value, ...(note ? { note } : {}) }));

/** @returns {Promise<object>} the sender as saved */
export const updateSender = async (id, changes) =>
  senderOf(await sendJSON(`${SENDERS_ROUTE}/${encodeURIComponent(id)}`, 'PATCH', changes));

export const removeSender = (id) =>
  sendJSON(`${SENDERS_ROUTE}/${encodeURIComponent(id)}`, 'DELETE');
