/**
 * security-findings/watch.js — tells the owner, inside the admin portal, when
 * Aikido has critical, high or past-due findings open.
 *
 * WHERE IT SHOWS. Only in private places: one item on the Dashboard's "waiting
 * on you" list (decision-center/sources.js, `security-findings`) and one
 * Telegram message. Never a GitHub issue: the repository is public, and even
 * a count tells a reader what to look for. The detail stays on the Health
 * page's Security findings tab and in Aikido.
 *
 * WHY IT RUNS FROM checkAgentHealth AND NOT ITS OWN TIMER. The same reason the
 * cost watch and the server deploy watch do: that timer is armed, runs every
 * five minutes and holds the notifier, while a new timer is off until the
 * owner arms it. `checkIfDue` is one point read when nothing is due.
 *
 * WHAT IT DOES, at most once per WATCH_INTERVAL_MS
 *   1. Reads Aikido with the site's own key (aikido-summary.js readSummary),
 *      keeps the counts only, and stores them in admin_config/
 *      security_findings_watch.
 *   2. When something needs attention and the counts differ from the last
 *      ones the owner was told, sends ONE Telegram message and records them,
 *      so the same state is not told twice. When nothing needs attention the
 *      record is cleared, so a return is told again.
 * Not configured (no key): nothing is read or written. A failed read is
 * stored as `ok: false` with its HTTP status, and the counts from the last
 * good read are kept, so the Dashboard item does not vanish on a bad hour.
 */
import { ADMIN_CONFIG_PARTITION } from "../cosmos-client.js";
import { isLostWriteRace } from "../cosmos-precondition.js";
import { readKey } from "../ai/router.js";
import { aikidoOrigin, createAikidoTokenSource } from "./aikido-api.js";
import { SEVERITIES, readSummary } from "./aikido-summary.js";

export const SECURITY_FINDINGS_WATCH_DOC_ID = "security_findings_watch";
export const SECURITY_FINDINGS_HREF = "/admin/health?tab=security-findings";
export const SECURITY_FINDINGS_SOURCE = "security_findings";
export const WATCH_INTERVAL_MS = 6 * 60 * 60 * 1000;

const CONTAINER = "admin_config";
const PK = { partitionKey: ADMIN_CONFIG_PARTITION };

const n = (value) => (Number.isFinite(value) ? value : 0);

/** What needs attention in a stored record: critical, high and past due. */
export function attentionOf(record) {
  const critical = n(record?.bySeverity?.critical);
  const high = n(record?.bySeverity?.high);
  const overdue = n(record?.overdue);
  return { critical, high, overdue, needed: critical + high + overdue > 0 };
}

/** The one line the Dashboard and Telegram both say. */
export function attentionTitle(record) {
  const { critical, high, overdue } = attentionOf(record);
  const parts = [];
  if (critical) parts.push(`${critical} critical`);
  if (high) parts.push(`${high} high`);
  const opened = parts.length
    ? `${parts.join(" and ")} security finding${critical + high === 1 ? "" : "s"} open`
    : "";
  const late = overdue ? `${overdue} past the fix date` : "";
  return `Aikido: ${[opened, late].filter(Boolean).join(", ")}`;
}

const signatureOf = (record) => {
  const { critical, high, overdue } = attentionOf(record);
  return `${critical}|${high}|${overdue}`;
};

async function writeRecord(store, current, next) {
  try {
    if (current)
      await store.replaceDocIfMatch(
        CONTAINER,
        { ...next, _etag: current._etag },
        PK,
      );
    else await store.createDoc(CONTAINER, next);
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
  return true;
}

/** The record after a read: the new counts, or the old ones kept beside the failure. */
function nextRecord(kept, result, at) {
  if (result.value) {
    const { total, bySeverity, overdue, unclassified } = result.value;
    const bySev = Object.fromEntries(
      SEVERITIES.map((s) => [s, n(bySeverity?.[s])]),
    );
    return {
      ...kept,
      ok: true,
      status: 200,
      readAt: at,
      total: n(total),
      bySeverity: bySev,
      overdue: n(overdue),
      unclassified: n(unclassified),
    };
  }
  return { ...kept, ok: false, status: result.refusal?.status ?? 0 };
}

/** One Telegram message for a record that needs attention; true when it went. */
async function tell(notifier, record) {
  if (!notifier) return false;
  const { critical, high, overdue } = attentionOf(record);
  const message = [
    `Open: ${critical} critical, ${high} high; ${overdue} past the date Aikido set for a fix.`,
    "",
    `Read them on the Health page: ${SECURITY_FINDINGS_HREF}`,
  ].join("\n");
  const outcome = await notifier.notifyTelegram({
    title: attentionTitle(record),
    message,
    severity: critical ? "critical" : "warning",
    source: SECURITY_FINDINGS_SOURCE,
  });
  return outcome?.sent === true;
}

/** Whether the last attempt was too recent to read Aikido again. */
function tooSoon(current, atMs) {
  const last = Date.parse(current?.lastAttemptAt ?? "");
  return Number.isFinite(last) && atMs - last < WATCH_INTERVAL_MS;
}

/**
 * Bring the record's attention fields up to date after a good read, telling
 * Telegram when the state is new. Changes `record`; true when a message went.
 */
async function noteAttention(notifier, record, atIso) {
  if (!attentionOf(record).needed) {
    record.attentionSince = null;
    record.notifiedSignature = null;
    return false;
  }
  record.attentionSince = record.attentionSince ?? atIso;
  if (record.notifiedSignature === signatureOf(record)) return false;
  const told = await tell(notifier, record);
  if (told) record.notifiedSignature = signatureOf(record);
  return told;
}

/** One due run; throws only on a store or network failure, which checkIfDue catches. */
async function run(deps, credentials) {
  const at = deps.now();
  const current = await deps.store.readDoc(CONTAINER, SECURITY_FINDINGS_WATCH_DOC_ID, ADMIN_CONFIG_PARTITION);
  if (tooSoon(current, at.getTime())) return { checked: false, reason: "not due" };
  const result = await readSummary(deps.reader, aikidoOrigin(deps.env), credentials);
  const { _etag, _rid, _self, _attachments, _ts, ...kept } = current ?? {};
  const base = { ...kept, id: SECURITY_FINDINGS_WATCH_DOC_ID, configScope: ADMIN_CONFIG_PARTITION, lastAttemptAt: at.toISOString() };
  const record = nextRecord(base, result, at.toISOString());
  if (!record.ok) deps.log.warn?.(`[securityFindingsWatch] Aikido answered ${record.status}`);
  const told = record.ok ? await noteAttention(deps.notifier, record, at.toISOString()) : false;
  const written = await writeRecord(deps.store, current, record);
  return { checked: true, ok: record.ok, attention: attentionOf(record).needed, told, written };
}

/** The word checkAgentHealth's summary records for one outcome. */
function outcomeWord(outcome) {
  if (!outcome.checked) return outcome.reason === "failed" ? "failed" : "not due";
  if (!outcome.ok) return "unread";
  return outcome.attention ? "attention" : "clear";
}

/**
 * @param {object} deps
 * @param {object} deps.store readDoc, createDoc, replaceDocIfMatch
 * @param {{ notifyTelegram: Function }|null} [deps.notifier]
 * @param {Record<string,string|undefined>} [deps.env]
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {() => Date} [deps.now]
 * @param {object} [deps.log]
 */
export function createSecurityFindingsWatch({
  store,
  notifier = null,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  log = {},
}) {
  const tokenSource = createAikidoTokenSource({ fetch: fetchImpl, nowMs: () => now().getTime() });
  const deps = { store, notifier, env, now, log, reader: { fetchImpl, now, tokenSource } };

  /** Run when due; never throws (checkAgentHealth's other work must finish). */
  async function checkIfDue() {
    const clientId = readKey(env, "AIKIDO_CLIENT_ID");
    const clientSecret = readKey(env, "AIKIDO_CLIENT_SECRET");
    if (!clientId || !clientSecret) return { checked: false, reason: "not configured" };
    try {
      return await run(deps, { clientId, clientSecret });
    } catch (error) {
      log.warn?.(`[securityFindingsWatch] failed (${error?.code ?? error?.name ?? "error"})`);
      return { checked: false, reason: "failed" };
    }
  }

  /** checkIfDue as one word for checkAgentHealth's summary: attention, clear, unread, not due or failed. */
  const status = async () => outcomeWord(await checkIfDue());

  return { checkIfDue, status };
}

/** The stored record, or null when the watch has never written one. */
export const readSecurityFindingsRecord = (store) =>
  store.readDoc(
    CONTAINER,
    SECURITY_FINDINGS_WATCH_DOC_ID,
    ADMIN_CONFIG_PARTITION,
  );
