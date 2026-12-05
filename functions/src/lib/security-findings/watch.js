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
 *      ones the owner was told, sends ONE Telegram message, so the same state
 *      is not told twice. The state is claimed first, by the ETag-guarded
 *      write of the record (`notifiedSignature`, with `notifySent: false`),
 *      and only the run that wins that write sends. A sent message is then
 *      confirmed (`notifySent: true`). A claim that was never confirmed (the
 *      send failed, or the confirming write did) is sent again by the next
 *      run, so an alert can be repeated once but never lost.
 *      The claim's write also stamps `lastAttemptAt`, so while a send is in
 *      flight any other run reads "not due" and cannot claim it too. When nothing
 *      needs attention the claim is cleared, so a return is told again.
 * Not configured (no key): nothing is read or written. A failed read (an
 * HTTP refusal, a timeout or a network failure, which is status 0) is stored
 * as `ok: false` with its status and the attempt's time, so the next read
 * still waits WATCH_INTERVAL_MS, and the counts from the last good read are
 * kept, so the Dashboard item does not vanish on a bad hour.
 */
import { ADMIN_CONFIG_PARTITION } from "../cosmos-client.js";
import { isLostWriteRace } from "../cosmos-precondition.js";
import { readKey } from "../ai/router.js";
import { SITE_ORIGIN } from "../cms/piece-address.js";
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

/** Write the record under its ETag; the stored document, or null when another run wrote first. */
async function writeRecord(store, current, next) {
  try {
    if (current)
      return await store.replaceDocIfMatch(
        CONTAINER,
        { ...next, _etag: current._etag },
        PK,
      );
    return await store.createDoc(CONTAINER, next);
  } catch (error) {
    if (isLostWriteRace(error)) return null;
    throw error;
  }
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
    // A full address: Telegram cannot open a link that starts at "/".
    `Read them on the Health page: ${SITE_ORIGIN}${SECURITY_FINDINGS_HREF}`,
  ].join("\n");
  const outcome = await notifier
    .notifyTelegram({
      title: attentionTitle(record),
      message,
      severity: critical ? "critical" : "warning",
      source: SECURITY_FINDINGS_SOURCE,
    })
    .catch(() => null);
  return outcome?.sent === true;
}

/** Whether the last attempt was too recent to read Aikido again. */
function tooSoon(current, atMs) {
  const last = Date.parse(current?.lastAttemptAt ?? "");
  return Number.isFinite(last) && atMs - last < WATCH_INTERVAL_MS;
}

/**
 * Bring the record's attention fields up to date after a good read. When the
 * state is new, or was claimed but never confirmed as sent, claims it and
 * answers true: the owner is told only after the claim is written. Changes `record`.
 */
function claimAttention(record, atIso) {
  if (!attentionOf(record).needed) {
    record.attentionSince = null;
    record.notifiedSignature = null;
    record.notifySent = null;
    return false;
  }
  record.attentionSince = record.attentionSince ?? atIso;
  const signature = signatureOf(record);
  if (record.notifiedSignature === signature && record.notifySent !== false) return false;
  record.notifiedSignature = signature;
  record.notifySent = false;
  return true;
}

/**
 * Send for a written claim and confirm it. A failed send leaves the claim
 * unconfirmed for the next run; a failed confirmation can only repeat the
 * message once, never lose it, so it is not allowed to fail the run.
 */
async function tellAndConfirm(deps, stored) {
  if (!(await tell(deps.notifier, stored))) return false;
  await writeRecord(deps.store, stored, { ...stored, notifySent: true }).catch(() => null);
  return true;
}

/** Read Aikido; a timeout or network failure is a refusal with status 0, so it is stored too. */
const readOrRefusal = (deps, credentials) =>
  readSummary(deps.reader, aikidoOrigin(deps.env), credentials).catch(() => ({
    refusal: { status: 0 },
  }));

/** One due run; throws only on a store failure, which checkIfDue catches. */
async function run(deps, credentials) {
  const at = deps.now();
  const atIso = at.toISOString();
  const current = await deps.store.readDoc(CONTAINER, SECURITY_FINDINGS_WATCH_DOC_ID, ADMIN_CONFIG_PARTITION);
  if (tooSoon(current, at.getTime())) return { checked: false, reason: "not due" };
  const result = await readOrRefusal(deps, credentials);
  const { _etag, _rid, _self, _attachments, _ts, ...kept } = current ?? {};
  const base = { ...kept, id: SECURITY_FINDINGS_WATCH_DOC_ID, configScope: ADMIN_CONFIG_PARTITION, lastAttemptAt: atIso };
  const record = nextRecord(base, result, atIso);
  if (!record.ok) deps.log.warn?.(`[securityFindingsWatch] Aikido answered ${record.status}`);
  const claimed = record.ok && claimAttention(record, atIso);
  const stored = await writeRecord(deps.store, current, record);
  const told = Boolean(stored) && claimed ? await tellAndConfirm(deps, stored) : false;
  return { checked: true, ok: record.ok, attention: attentionOf(record).needed, told, written: Boolean(stored) };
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
