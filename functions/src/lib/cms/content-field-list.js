/**
 * content-field-list.js: holds a content write to the list of writable
 * fields (content-writable-fields.js), in one of two modes.
 *
 *   report   (the default, and the only mode in use) a write that names a
 *            field outside the list goes ahead unchanged. Once the write
 *            has succeeded the fact is recorded twice: one log line, and
 *            one row in the audit container. Nothing is refused and nothing
 *            is removed.
 *   enforce  the write is answered 400 and names the fields, before
 *            anything is read or written. It is on only when the app
 *            setting CONTENT_FIELD_LIST_MODE is the word "enforce" (in any
 *            capitals, spaces around it ignored); no configuration sets it.
 *
 * TWO STEPS, so a refused request records nothing. A route calls
 * `planFieldCheck` before its write: it works out the names and, in enforce
 * mode, the 400. It calls `recordFieldCheck` only after its own write has
 * succeeded, so a request the route answers 400, 404, 409 or 422 adds no row
 * and no line, and the report counts real writes only.
 *
 * WHAT IS RECORDED, AND WHERE.
 *
 *   - The log line carries the mode, the route ("create" or "update"),
 *     whether a person or an agent key sent the write, and counts. It never
 *     says which person or which key. It names a field only when the name
 *     is one written in the code (KNOWN_FIELD_NAMES). A name the caller
 *     chose is text the caller wrote, so the line carries a count of those
 *     and a short digest of each (the first eight hex characters of its
 *     SHA-256), never the name.
 *   - The audit row (action `content_fields_outside_list`) is in the same
 *     private container that already lists the field names of every save
 *     (`updatedFields`, content-update.js), kept 90 days. Like every row
 *     written through recordMutationAudit it carries who made the request.
 *     It carries the field names, so someone can read which field it was. A
 *     name that is not a plain word of 60 characters or fewer is kept as
 *     its digest there too.
 *
 * Neither holds a document id, a value or a payload. An enforced refusal
 * writes the log line only: a refused request never writes to the store.
 *
 * NOTHING HERE CAN FAIL A WRITE in report mode. Working out the names and
 * recording them are each fenced: an error is logged as one fixed sentence
 * with the error's code, and the route carries on. The audit write is given
 * two seconds; a store that does not answer in that time is left behind.
 */
import { createHash } from "node:crypto";
import { isAgentUser } from "../agent-content/agent-keys.js";
import { recordMutationAudit } from "../audit.js";
import { errorCode } from "../http/error-response.js";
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
 * The mode in force. Only the word "enforce" enforces (in any capitals,
 * spaces around it ignored); a missing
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
 * The names a write is held to. A save trims a field name before it stores
 * it and skips an empty one (content-update-validation.js), so its names are
 * compared trimmed. A create stores each name exactly as sent, so its names
 * are compared exactly as sent: " title" is not "title" there.
 */
function sentNames(route, sent) {
  const keys = Object.keys(sent).map(String);
  return route === "update" ? keys.map((key) => key.trim()).filter(Boolean) : keys;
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
  return [...new Set(sentNames(route, sent))].filter(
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

/** "person" or "agent-key": the kind of caller, for the log line and the row's details. */
export const actorKind = (user) => (isAgentUser(user) ? "agent-key" : "person");

/** How long the audit write is waited for before the route carries on. */
export const RECORD_TIMEOUT_MS = 2000;

/** A log line that cannot throw into the route: a logger that fails is left alone. */
function warnSafely(context, line) {
  try {
    context?.warn?.(line);
  } catch {
    // Nothing to do: the write matters more than the line about it.
  }
}

/** The one log line. Counts, fixed words and names from the code only. */
function logOutside(context, { mode, route, actor, outside }) {
  const summary = logSummary(outside);
  const named = summary.named.join(", ") || "none";
  const digests = summary.digests.join(", ") || "none";
  warnSafely(
    context,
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
 * The names outside the list, fenced. In report mode an error here is
 * logged and read as "none", so the write goes on; in enforce mode it is
 * thrown, so a list that cannot be read never lets a write past it.
 */
function outsideOrNone(route, sent, mode, context) {
  try {
    return fieldsOutsideList(route, sent);
  } catch (error) {
    if (mode === "enforce") throw error;
    warnSafely(context, `[content-fields] the field list could not be checked (${errorCode(error)})`);
    return [];
  }
}

/**
 * Step one, before the route reads or writes: which fields are outside the
 * list, and in enforce mode the 400 to answer with. Writes nothing to the
 * store. An enforced refusal is logged here, as the one line.
 *
 * @param {object} args
 * @param {"create"|"update"} args.route
 * @param {unknown} args.sent - the object whose keys are the fields sent
 * @param {object} [args.user] - the guard's user
 * @param {object} [args.context] - the invocation context, for the log line
 * @param {Record<string, string|undefined>} [args.env]
 * @returns {{ route: string, mode: "report"|"enforce", actor: string, outside: string[], refusal: object|null }}
 */
export function planFieldCheck({ route, sent, user = null, context = null, env = process.env }) {
  const mode = fieldListMode(env);
  const outside = outsideOrNone(route, sent, mode, context);
  const plan = { route, mode, actor: actorKind(user), outside, refusal: null };
  if (mode === "enforce" && outside.length > 0) {
    logOutside(context, plan);
    plan.refusal = refusal(outside);
  }
  return plan;
}

/** `work`, or "timeout" when it has not settled in `ms`. The timer is always cleared. */
async function settledWithin(work, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The audit row, waited for at most `timeoutMs`. Awaited so the host does not end it early. */
async function writeAuditRow(plan, { user, store, context, now, timeoutMs }) {
  const write = recordMutationAudit(store, {
    action: FIELD_LIST_AUDIT_ACTION,
    actor: user,
    details: {
      route: plan.route,
      mode: plan.mode,
      actor: plan.actor,
      count: plan.outside.length,
      fields: auditNames(plan.outside),
    },
    context,
    ...(now && { now }),
  });
  // Left behind on a timeout; its own failure must not surface later.
  write.catch(() => {});
  const outcome = await settledWithin(write, timeoutMs);
  if (outcome === "timeout") {
    warnSafely(context, "[content-fields] the audit row was not confirmed in time; the write went ahead");
  }
}

/**
 * Step two, after the route's own write has succeeded: the log line and the
 * audit row. Does nothing when no field was outside the list. Never throws
 * and never waits longer than `timeoutMs` for the store.
 *
 * @param {ReturnType<typeof planFieldCheck>} plan
 * @param {object} args
 * @param {object} args.user - the guard's user
 * @param {{ upsertDoc: Function }} args.store
 * @param {object} [args.context]
 * @param {() => Date} [args.now]
 * @param {number} [args.timeoutMs]
 * @returns {Promise<void>}
 */
export async function recordFieldCheck(
  plan,
  { user, store, context = null, now, timeoutMs = RECORD_TIMEOUT_MS },
) {
  if (!plan || plan.outside.length === 0) return;
  logOutside(context, plan);
  try {
    await writeAuditRow(plan, { user, store, context, now, timeoutMs });
  } catch (error) {
    warnSafely(context, `[content-fields] the report could not be recorded (${errorCode(error)})`);
  }
}
