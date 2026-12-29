/**
 * cert-retirements/watch.js: reads every provider's own certification pages
 * once a day and keeps the retirements they state (record.js), so that the
 * Learn pages show them and the Calendar says a week before that a
 * certification is retiring.
 *
 * WHY IT RUNS FROM checkAgentHealth AND NOT ITS OWN TIMER. The same reason
 * the cost, server deploy and security watches do: that timer is armed, runs
 * every five minutes and holds the notifier, while a new timer is off until
 * the owner arms it.
 *
 * ONE PROVIDER A RUN. `checkIfDue` reads the provider that was read longest
 * ago, when that was CHECK_EVERY_MS ago or more. So a day's reading is spread
 * over nine short runs and never holds up the agent check for long.
 *
 * WHEN A PAGE CANNOT BE READ, what is already known stays. When it has been
 * so for a week, the owner is told once on Telegram, because from then on a
 * retirement could be missed. A retirement itself is never a message: the
 * Calendar is where the owner asked for it.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { SITE_ORIGIN } from '../cms/piece-address.js';
import { errorCode } from '../http/error-response.js';
import { PROVIDERS } from './pages.js';
import { readProvider } from './reader.js';
import { CERT_RETIREMENTS_CONTAINER, readRetirements, withReading } from './record.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

export const CHECK_EVERY_MS = 23 * 60 * 60 * 1000;
export const TELL_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

const LABELS = Object.freeze({
  azure: 'Microsoft',
  aws: 'AWS',
  gcp: 'Google Cloud',
  github: 'GitHub',
  terraform: 'HashiCorp',
  vmware: 'VMware',
  ansible: 'Red Hat',
  finops: 'FinOps Foundation',
  docker: 'Docker',
});

const checkedMs = (record, provider) => Date.parse(record?.providers?.[provider]?.checkedAt ?? '') || 0;

/** The provider read longest ago, or null when all were read in the last day. */
export function dueProvider(record, atMs) {
  const [next] = [...PROVIDERS].sort((a, b) => checkedMs(record, a) - checkedMs(record, b));
  return atMs - checkedMs(record, next) >= CHECK_EVERY_MS ? next : null;
}

/** Write the record under its ETag; the stored document, or null when another run wrote first. */
async function write(store, current, next) {
  try {
    if (!current) return await store.createDoc(CERT_RETIREMENTS_CONTAINER, next);
    return await store.replaceDocIfMatch(
      CERT_RETIREMENTS_CONTAINER,
      { ...next, _etag: current._etag },
      { partitionKey: ADMIN_CONFIG_PARTITION }
    );
  } catch (error) {
    if (isLostWriteRace(error)) return null;
    throw error;
  }
}

/** Whether the owner should hear that this provider's pages have been unread for a week. */
function shouldTell({ unreadSince, toldAt }, atMs) {
  return Boolean(unreadSince) && !toldAt && atMs - Date.parse(unreadSince) >= TELL_AFTER_MS;
}

/** One message; true when it went. */
async function tell(notifier, provider, { unread }) {
  const outcome = await notifier
    ?.notifyTelegram({
      title: `${LABELS[provider]} certification pages can't be read`,
      message: [
        `For a week the site could not read ${unread.length === 1 ? 'this page' : `these ${unread.length} pages`}, so a retirement announced there would not reach your Calendar:`,
        ...unread,
        '',
        `What was found before is still shown: ${SITE_ORIGIN}/${provider}/education`,
      ].join('\n'),
      severity: 'warning',
      source: 'cert_retirements',
    })
    .catch(() => null);
  return outcome?.sent === true;
}

/** Clean of what the database adds to a document. */
const contentOf = ({ _etag, _rid, _self, _attachments, _ts, ...content }) => content;

/** One due run; throws only on a store failure, which checkIfDue catches. */
async function run({ store, notifier, now, fetchPage }) {
  const at = now();
  const atIso = at.toISOString();
  const current = await readRetirements(store);
  const provider = dueProvider(current, at.getTime());
  if (!provider) return { checked: false, reason: 'not due' };
  const reading = await readProvider(provider, atIso.slice(0, 10), fetchPage);
  const stored = await write(store, current, withReading(contentOf(current ?? {}), provider, reading, atIso));
  const outcome = { checked: true, provider, found: reading.found.length, unread: reading.unread.length, told: false };
  const state = stored?.providers[provider];
  if (state && shouldTell(state, at.getTime()) && (await tell(notifier, provider, state))) {
    const providers = { ...stored.providers, [provider]: { ...state, toldAt: atIso } };
    // A mark that is not kept can only repeat the message tomorrow, never lose it.
    await write(store, stored, { ...contentOf(stored), providers }).catch(() => null);
    outcome.told = true;
  }
  return outcome;
}

/**
 * @param {object} deps
 * @param {object} deps.store readDoc, createDoc, replaceDocIfMatch
 * @param {{ notifyTelegram: Function }|null} [deps.notifier]
 * @param {Function} [deps.fetchPage] guardedFetch, or a stand-in in tests
 * @param {() => Date} [deps.now]
 * @param {object} [deps.log]
 */
export function createCertRetirementsWatch({ store, notifier = null, fetchPage, now = () => new Date(), log = {} }) {
  /** Run when due; never throws (checkAgentHealth's other work must finish). */
  async function checkIfDue() {
    try {
      const outcome = await run({ store, notifier, now, fetchPage });
      if (outcome.unread) log.warn?.(`[certRetirements] ${outcome.unread} ${outcome.provider} page(s) could not be read`);
      return outcome;
    } catch (error) {
      log.warn?.(`[certRetirements] failed (${errorCode(error)})`);
      return { checked: false, reason: 'failed' };
    }
  }

  /** checkIfDue as one word for checkAgentHealth's summary: not due, failed, partly or read. */
  async function status() {
    const outcome = await checkIfDue();
    if (!outcome.checked) return outcome.reason;
    return outcome.unread ? 'partly' : 'read';
  }

  return { checkIfDue, status };
}
