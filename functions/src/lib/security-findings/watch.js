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
  const reader = {
    fetchImpl,
    now,
    tokenSource: createAikidoTokenSource({
      fetch: fetchImpl,
      nowMs: () => now().getTime(),
    }),
  };

  async function tell(record) {
    if (!notifier) return false;
    const { critical, high, overdue } = attentionOf(record);
    const message = [
      `Open: ${critical} critical, ${high} high; ${overdue} past the date Aikido set for a fix.`,
      "",
      `Read them on the Health page: ${SECURITY_FINDINGS_HREF}`,
    ].join("\n");
    const severity = critical ? "critical" : "warning";
    const outcome = await notifier.notifyTelegram({
      title: attentionTitle(record),
      message,
      severity,
      source: SECURITY_FINDINGS_SOURCE,
    });
    return outcome?.sent === true;
  }

  async function run() {
    const clientId = readKey(env, "AIKIDO_CLIENT_ID");
    const clientSecret = readKey(env, "AIKIDO_CLIENT_SECRET");
    if (!clientId || !clientSecret)
      return { checked: false, reason: "not configured" };
    const at = now();
    const current = await store.readDoc(
      CONTAINER,
      SECURITY_FINDINGS_WATCH_DOC_ID,
      ADMIN_CONFIG_PARTITION,
    );
    const last = Date.parse(current?.lastAttemptAt ?? "");
    if (Number.isFinite(last) && at.getTime() - last < WATCH_INTERVAL_MS)
      return { checked: false, reason: "not due" };

    const result = await readSummary(reader, aikidoOrigin(env), {
      clientId,
      clientSecret,
    });
    const { _etag, _rid, _self, _attachments, _ts, ...kept } = current ?? {};
    const record = nextRecord(
      {
        ...kept,
        id: SECURITY_FINDINGS_WATCH_DOC_ID,
        configScope: ADMIN_CONFIG_PARTITION,
        lastAttemptAt: at.toISOString(),
      },
      result,
      at.toISOString(),
    );
    let told = false;
    if (record.ok) {
      const { needed } = attentionOf(record);
      if (!needed) {
        record.attentionSince = null;
        record.notifiedSignature = null;
      } else {
        record.attentionSince = record.attentionSince ?? at.toISOString();
        if (record.notifiedSignature !== signatureOf(record)) {
          told = await tell(record);
          if (told) record.notifiedSignature = signatureOf(record);
        }
      }
    } else {
      log.warn?.(`[securityFindingsWatch] Aikido answered ${record.status}`);
    }
    const written = await writeRecord(store, current, record);
    return {
      checked: true,
      ok: record.ok,
      attention: attentionOf(record).needed,
      told,
      written,
    };
  }

  /** Run when due; never throws (checkAgentHealth's other work must finish). */
  async function checkIfDue() {
    try {
      return await run();
    } catch (error) {
      log.warn?.(
        `[securityFindingsWatch] failed (${error?.code ?? error?.name ?? "error"})`,
      );
      return { checked: false, reason: "failed" };
    }
  }

  return { checkIfDue };
}

/** The stored record, or null when the watch has never written one. */
export const readSecurityFindingsRecord = (store) =>
  store.readDoc(
    CONTAINER,
    SECURITY_FINDINGS_WATCH_DOC_ID,
    ADMIN_CONFIG_PARTITION,
  );
