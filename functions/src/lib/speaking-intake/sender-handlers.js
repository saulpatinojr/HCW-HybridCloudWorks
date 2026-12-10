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
import { randomUUID } from "node:crypto";

import { recordMutationAudit } from "../audit.js";
import { readJsonBodyWithin } from "../http/bounded-body.js";
import {
  authoredMessage,
  errorResponse,
  isAuthoredError,
} from "../http/error-response.js";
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
} from "./senders.js";

export const SENDERS_ROLE = "editor";

export const AUDIT_ACTIONS = Object.freeze({
  created: "speaking_intake_sender_added",
  updated: "speaking_intake_sender_updated",
  deleted: "speaking_intake_sender_removed",
  settings: "speaking_intake_settings_updated",
});

/** A request body past this many bytes is refused before it is parsed. */
export const MAX_BODY_BYTES = 4_000;

export const privateJson = (status, body) => ({
  status,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
  },
  body: JSON.stringify(body),
});

/** A refusal this code wrote answers as itself; anything else is the fixed failure sentence. */
export function failed(context, request, sentence, error) {
  if (
    isAuthoredError(error) &&
    Number.isInteger(error.status) &&
    error.status < 500
  ) {
    return privateJson(error.status, {
      ok: false,
      error: authoredMessage(error, sentence),
    });
  }
  return errorResponse(context, sentence, error, 500, request);
}

/**
 * The body, counted as it arrives, so one with no or a false Content-Length
 * is still never buffered past the limit. Anything that is not a JSON object
 * reads as {} and is then refused by the sender checks for what it lacks.
 */
async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_BODY_BYTES);
  if (read.tooLarge) {
    throw new SenderValidationError("The request is too large to be a sender.");
  }
  return read.body;
}

function senderIdOf(request) {
  const id = request.params?.senderId;
  if (!isSenderId(id)) throw new SenderNotFoundError();
  return id;
}

/**
 * The list edits, one per route, kept outside the handlers so each is a plain
 * function of the stored list. Each returns what changeSenders expects.
 */
export function addSender(senders, fields, fresh) {
  // Adding the same address or domain twice finds the first entry and writes
  // nothing, so it cannot race a real edit.
  const same = senders.find(
    (row) => row.kind === fields.kind && row.value === fields.value,
  );
  if (same)
    return { senders, result: { row: same, added: false }, write: false };
  if (senders.length >= MAX_SENDERS) {
    throw new SenderValidationError(
      `The list holds at most ${MAX_SENDERS} senders. Remove one first.`,
    );
  }
  return { senders: [...senders, fresh], result: { row: fresh, added: true } };
}

export function updateSender(senders, id, patch, at) {
  const row = senders.find((entry) => entry.id === id);
  if (!row) throw new SenderNotFoundError();
  const next = { ...row, ...patch, updatedAt: at };
  return {
    senders: senders.map((entry) => (entry.id === id ? next : entry)),
    result: next,
  };
}

export function removeSender(senders, id) {
  const row = senders.find((entry) => entry.id === id);
  if (!row) throw new SenderNotFoundError();
  return { senders: senders.filter((entry) => entry.id !== id), result: row };
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function, upsertDoc: Function }} deps.store
 *        upsertDoc only for the audit row
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createSenderHandlers({
  guard,
  store,
  now = () => new Date(),
  uuid = randomUUID,
}) {
  const audit = (action, user, resource, details, context) =>
    recordMutationAudit(store, {
      action,
      actor: user,
      resource,
      details,
      now,
      uuid,
      context,
    });

  const auditRow = (action, user, row, context, fields = null) =>
    audit(
      action,
      user,
      `admin_config:speaking_email_whitelist:${row.id}`,
      {
        senderId: row.id,
        kind: row.kind,
        enabled: row.enabled !== false,
        ...(fields ? { fields } : {}),
      },
      context,
    );

  // Every route: the editor role first, then the work, and one sentence for a failure.
  const route = (sentence, work) => async (request, context) => {
    const auth = await guard.requireRole(request, SENDERS_ROLE);
    if (auth.error) return auth.error;
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return failed(context, request, sentence, error);
    }
  };

  const edit = (change) => changeSenders(store, change, { now });

  return {
    list: route("Failed to read the email intake senders", async () => {
      const config = await readIntakeConfig(store);
      const senders = config.senders.map(presentSender);
      return privateJson(200, {
        ok: true,
        senders,
        total: senders.length,
        sendReceipts: config.sendReceipts,
      });
    }),

    create: route(
      "Failed to add the email intake sender",
      async (request, context, user) => {
        const fields = parseCreateBody(await readBody(request));
        const at = now().toISOString();
        const fresh = {
          id: uuid(),
          ...fields,
          enabled: true,
          addedAt: at,
          updatedAt: at,
        };
        const { result } = await edit((senders) =>
          addSender(senders, fields, fresh),
        );
        if (result.added)
          await auditRow(AUDIT_ACTIONS.created, user, result.row, context);
        return privateJson(result.added ? 201 : 200, {
          ok: true,
          added: result.added,
          sender: presentSender(result.row),
        });
      },
    ),

    update: route(
      "Failed to update the email intake sender",
      async (request, context, user) => {
        const id = senderIdOf(request);
        const patch = parsePatchBody(await readBody(request));
        const at = now().toISOString();
        const { result } = await edit((senders) =>
          updateSender(senders, id, patch, at),
        );
        await auditRow(
          AUDIT_ACTIONS.updated,
          user,
          result,
          context,
          Object.keys(patch),
        );
        return privateJson(200, { ok: true, sender: presentSender(result) });
      },
    ),

    remove: route(
      "Failed to remove the email intake sender",
      async (request, context, user) => {
        const id = senderIdOf(request);
        const { result } = await edit((senders) => removeSender(senders, id));
        await auditRow(AUDIT_ACTIONS.deleted, user, result, context);
        return privateJson(200, { ok: true, id });
      },
    ),

    settings: route(
      "Failed to save the email intake settings",
      async (request, context, user) => {
        const next = parseSettingsBody(await readBody(request));
        await edit((senders) => ({ senders, result: null, settings: next }));
        await audit(
          AUDIT_ACTIONS.settings,
          user,
          "admin_config:speaking_email_whitelist",
          { sendReceipts: next.sendReceipts },
          context,
        );
        return privateJson(200, { ok: true, sendReceipts: next.sendReceipts });
      },
    ),
  };
}
