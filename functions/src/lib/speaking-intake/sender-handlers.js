/**
 * speaking-intake/sender-handlers.js — the four routes behind the "Email
 * intake senders" card on Speaking → Settings (#2163).
 *
 *   GET    cms/speaking-intake/senders              the list          editor
 *   POST   cms/speaking-intake/senders              add one           editor
 *   PATCH  cms/speaking-intake/senders/{senderId}   note, on or off   editor
 *   DELETE cms/speaking-intake/senders/{senderId}   remove one        editor
 *   PATCH  cms/speaking-intake/settings             receipts on/off   editor
 *
 * Editor and above, like the Calendar Alerts routes this copies. An audit row
 * records each change by the entry's id and kind only: an address is a
 * person's, so it never reaches a log or an audit row. Answers are
 * `Cache-Control: private, no-store`.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import {
  MAX_SENDERS,
  SenderNotFoundError,
  SenderValidationError,
  changeSenders,
  isSenderId,
  parseCreateBody,
  parsePatchBody,
  parseSettingsBody,
  presentSender,
  readIntakeConfig,
} from './senders.js';

export const SENDERS_ROLE = 'editor';

export const AUDIT_ACTIONS = Object.freeze({
  created: 'speaking_intake_sender_added',
  updated: 'speaking_intake_sender_updated',
  deleted: 'speaking_intake_sender_removed',
  settings: 'speaking_intake_settings_updated',
});

/** A request body past this many bytes is refused before it is parsed. */
export const MAX_BODY_BYTES = 4_000;

export const privateJson = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

/** A refusal this code wrote answers as itself; anything else is the fixed failure sentence. */
export function failed(context, request, sentence, error) {
  if (isAuthoredError(error) && Number.isInteger(error.status) && error.status < 500) {
    return privateJson(error.status, { ok: false, error: authoredMessage(error, sentence) });
  }
  return errorResponse(context, sentence, error, 500, request);
}

async function readBody(request) {
  const declared = Number(request.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new SenderValidationError('The request is too large to be a sender.');
  }
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new SenderValidationError('The body must be a JSON object.');
  }
  return body;
}

function senderIdOf(request) {
  const id = request.params?.senderId;
  if (!isSenderId(id)) throw new SenderNotFoundError();
  return id;
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function, upsertDoc: Function }} deps.store
 *        upsertDoc only for the audit row
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createSenderHandlers({ guard, store, now = () => new Date(), uuid = randomUUID }) {
  const audit = (action, user, row, context, fields = null) =>
    recordMutationAudit(store, {
      action,
      actor: user,
      resource: `admin_config:speaking_email_whitelist:${row.id}`,
      details: { senderId: row.id, kind: row.kind, enabled: row.enabled !== false, ...(fields ? { fields } : {}) },
      now,
      uuid,
      context,
    });

  return {
    async list(request, context) {
      const auth = await guard.requireRole(request, SENDERS_ROLE);
      if (auth.error) return auth.error;
      try {
        const config = await readIntakeConfig(store);
        const senders = config.senders.map(presentSender);
        return privateJson(200, { ok: true, senders, total: senders.length, sendReceipts: config.sendReceipts });
      } catch (error) {
        return failed(context, request, 'Failed to read the email intake senders', error);
      }
    },

    async create(request, context) {
      const auth = await guard.requireRole(request, SENDERS_ROLE);
      if (auth.error) return auth.error;
      try {
        const fields = parseCreateBody(await readBody(request));
        const at = now().toISOString();
        const fresh = { id: uuid(), ...fields, enabled: true, addedAt: at, updatedAt: at };
        const { result } = await changeSenders(
          store,
          (senders) => {
            // Adding the same address or domain twice finds the first entry
            // and writes nothing, so it cannot race a real edit.
            const same = senders.find((row) => row.kind === fields.kind && row.value === fields.value);
            if (same) return { senders, result: { row: same, added: false }, write: false };
            if (senders.length >= MAX_SENDERS) {
              throw new SenderValidationError(`The list holds at most ${MAX_SENDERS} senders. Remove one first.`);
            }
            return { senders: [...senders, fresh], result: { row: fresh, added: true } };
          },
          { now }
        );
        if (result.added) await audit(AUDIT_ACTIONS.created, auth.user, result.row, context);
        return privateJson(result.added ? 201 : 200, { ok: true, added: result.added, sender: presentSender(result.row) });
      } catch (error) {
        return failed(context, request, 'Failed to add the email intake sender', error);
      }
    },

    async update(request, context) {
      const auth = await guard.requireRole(request, SENDERS_ROLE);
      if (auth.error) return auth.error;
      try {
        const id = senderIdOf(request);
        const patch = parsePatchBody(await readBody(request));
        const at = now().toISOString();
        const { result } = await changeSenders(
          store,
          (senders) => {
            const row = senders.find((entry) => entry.id === id);
            if (!row) throw new SenderNotFoundError();
            const next = { ...row, ...patch, updatedAt: at };
            return { senders: senders.map((entry) => (entry.id === id ? next : entry)), result: next };
          },
          { now }
        );
        await audit(AUDIT_ACTIONS.updated, auth.user, result, context, Object.keys(patch));
        return privateJson(200, { ok: true, sender: presentSender(result) });
      } catch (error) {
        return failed(context, request, 'Failed to update the email intake sender', error);
      }
    },

    async remove(request, context) {
      const auth = await guard.requireRole(request, SENDERS_ROLE);
      if (auth.error) return auth.error;
      try {
        const id = senderIdOf(request);
        const { result } = await changeSenders(
          store,
          (senders) => {
            const row = senders.find((entry) => entry.id === id);
            if (!row) throw new SenderNotFoundError();
            return { senders: senders.filter((entry) => entry.id !== id), result: row };
          },
          { now }
        );
        await audit(AUDIT_ACTIONS.deleted, auth.user, result, context);
        return privateJson(200, { ok: true, id });
      } catch (error) {
        return failed(context, request, 'Failed to remove the email intake sender', error);
      }
    },

    async settings(request, context) {
      const auth = await guard.requireRole(request, SENDERS_ROLE);
      if (auth.error) return auth.error;
      try {
        const next = parseSettingsBody(await readBody(request));
        await changeSenders(store, (senders) => ({ senders, result: null, settings: next }), { now });
        await recordMutationAudit(store, {
          action: AUDIT_ACTIONS.settings,
          actor: auth.user,
          resource: 'admin_config:speaking_email_whitelist',
          details: { sendReceipts: next.sendReceipts },
          now,
          uuid,
          context,
        });
        return privateJson(200, { ok: true, sendReceipts: next.sendReceipts });
      } catch (error) {
        return failed(context, request, 'Failed to save the email intake settings', error);
      }
    },
  };
}
