/**
 * content-field-list.js: holds a content write to the list of writable
 * fields (content-writable-fields.js), in one of two modes.
 *
 *   report   (the default, and the only mode in use) a write that names a
 *            field outside the list goes ahead unchanged. The fact is
 *            recorded twice: one log line, and one row in the audit
 *            container. Nothing is refused and nothing is removed.
 *   enforce  the write is answered 400 and names the fields. It is on only
 *            when the app setting CONTENT_FIELD_LIST_MODE is exactly
 *            "enforce"; no configuration sets it.
 *
 * WHAT IS RECORDED, AND WHERE.
 *
 *   - The log line carries the mode, the route ("create" or "update"),
 *     whether a person or an agent key sent the write, and counts. It names
 *     a field only when the name is one written in the code
 *     (KNOWN_FIELD_NAMES). A name the caller chose is text the caller wrote,
 *     so the line carries a count of those and a short digest of each (the
 *     first eight hex characters of its SHA-256), never the name.
 *   - The audit row (action `content_fields_outside_list`) is in the same
 *     private container that already lists the field names of every save
 *     (`updatedFields`, content-update.js), kept 90 days. It carries the
 *     names, so someone can read which field it was. A name that is not a
 *     plain word of 60 characters or fewer is kept as its digest there too.
 *
 * Neither holds a document id, a value or a payload.
 *
 * A failure to record never fails the write: recordMutationAudit swallows
 * its own error and logs the error's code.
 */
import { createHash } from "node:crypto";
import { isAgentUser } from "../agent-content/agent-keys.js";
import { recordMutationAudit } from "../audit.js";
import {
  KNOWN_FIELD_NAMES,
  isHandledField,
  writableFieldsFor,
} from "./content-writable-fields.js";

/** The app setting that picks the mode. */
export const FIELD_LIST_MODE_SETTING = "CONTENT_FIELD_LIST_MODE";

export const FIELD_LIST_AUDIT_ACTION = "content_fields_outside_list";

/** A name the audit row keeps as written: a plain word, at most 60 characters. */
const PLAIN_NAME = /^[A-Za-z][A-Za-z0-9 _-]{0,59}$/;

/** The most names one audit row or one answer carries. */
const MAX_NAMES = 40;

const json = (status, body) => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/**
 * The mode in force. Only the exact word "enforce" enforces; a missing
 * setting, an empty one or a misspelt one reports, so a typing mistake can
 * never start refusing writes.
 *
 * @param {Record<string, string|undefined>} [env]
 * @returns {"report"|"enforce"}
 */
export function fieldListMode(env = process.env) {
  const setting = String(env?.[FIELD_LIST_MODE_SETTING] ?? "")
    .trim()
    .toLowerCase();
  return setting === "enforce" ? "enforce" : "report";
}

/**
 * The field names of a write that are outside the route's list, each once,
 * in the order sent. A field the route drops or overwrites is not counted.
 *
 * @param {string} route - "create" or "update"
 * @param {unknown} sent - the object whose keys are the fields sent
 * @returns {string[]}
 */
export function fieldsOutsideList(route, sent) {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return [];
  const writable = writableFieldsFor(route);
  const names = Object.keys(sent)
    .map((key) => String(key).trim())
    .filter(Boolean);
  return [...new Set(names)].filter(
    (name) => !writable.has(name) && !isHandledField(route, name),
  );
}

/** The first eight hex characters of a name's SHA-256. */
export function nameDigest(name) {
  return createHash("sha256").update(String(name), "utf8").digest("hex").slice(0, 8);
}

/**
 * What a log line may say about the fields: the ones named in the code, and
 * for the rest a count and digests.
 *
 * @param {string[]} outside
 * @returns {{ total: number, named: string[], otherCount: number, digests: string[] }}
 */
export function logSummary(outside) {
  const named = outside.filter((name) => KNOWN_FIELD_NAMES.has(name));
  const others = outside.filter((name) => !KNOWN_FIELD_NAMES.has(name));
  return {
    total: outside.length,
    named,
    otherCount: others.length,
    digests: others.slice(0, MAX_NAMES).map(nameDigest),
  };
}

/** The names as the audit row keeps them: a plain word as written, any other as its digest. */
export function auditNames(outside) {
  return outside
    .slice(0, MAX_NAMES)
    .map((name) => (PLAIN_NAME.test(name) ? name : `sha256:${nameDigest(name)}`));
}

/** "person" or "agent-key": who sent the write, never which one. */
export const actorKind = (user) => (isAgentUser(user) ? "agent-key" : "person");

/** The one log line. Counts, fixed words and names from the code only. */
function logOutside(context, { mode, route, actor, outside }) {
  const summary = logSummary(outside);
  const named = summary.named.join(", ") || "none";
  const digests = summary.digests.join(", ") || "none";
  context?.warn?.(
    `[content-fields] ${mode}: ${route} by ${actor} named ${summary.total} field(s) outside the list; known: ${named}; other: ${summary.otherCount} (digests: ${digests})`,
  );
}

/** The 400 an enforced list answers with. It names the caller's own fields back to it. */
function refusal(outside) {
  const shown = outside.slice(0, MAX_NAMES).map((name) => name.slice(0, 120));
  return json(400, {
    success: false,
    code: "FIELD_NOT_WRITABLE",
    error: `These fields cannot be written through this route: ${shown.join(", ")}`,
    fields: shown,
  });
}

/**
 * Hold one write to the route's list.
 *
 * @param {object} args
 * @param {"create"|"update"} args.route
 * @param {unknown} args.sent - the object whose keys are the fields sent
 * @param {object} args.user - the guard's user
 * @param {{ upsertDoc: Function }} args.store
 * @param {object} [args.context] - the invocation context, for the log line
 * @param {Record<string, string|undefined>} [args.env]
 * @param {() => Date} [args.now]
 * @returns {Promise<object|null>} the 400 in enforce mode; null when the
 *   write goes on, which is always the case in report mode
 */
export async function checkFieldList({
  route,
  sent,
  user,
  store,
  context = null,
  env = process.env,
  now,
}) {
  const outside = fieldsOutsideList(route, sent);
  if (outside.length === 0) return null;
  const mode = fieldListMode(env);
  const actor = actorKind(user);
  logOutside(context, { mode, route, actor, outside });
  await recordMutationAudit(store, {
    action: FIELD_LIST_AUDIT_ACTION,
    actor: user,
    details: {
      route,
      mode,
      actor,
      count: outside.length,
      fields: auditNames(outside),
    },
    context,
    ...(now && { now }),
  });
  return mode === "enforce" ? refusal(outside) : null;
}
