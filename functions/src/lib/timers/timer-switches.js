/**
 * timers/timer-switches.js: the timers the owner can turn on and off in
 * Admin (Integrations, Setup), and the one document that keeps the choice,
 * `admin_config/timer_switches`.
 *
 * A timer in SWITCHES does its work when the timers' master switch is not
 * off AND the owner's choice says so. Until the owner has chosen, its
 * FEATURE_FLAG_<NAME> decides, as it does for every other timer
 * (flag-gate.js). So Terraform keeps two things: the master switch, which
 * nothing here can lift, and where a timer starts from.
 *
 * WHAT IS NOT ON THE LIST, AND WHY. A timer that deletes, publishes, sends to
 * subscribers or keeps the site itself running is not switched from a page.
 * Adding one is one entry in SWITCHES, and a test holds each entry to a timer
 * that exists and to its flag.
 *
 * alert-timer-overdue (infra/observability.tf) needs nothing for this: it
 * watches whether the host starts a timer, and one that is switched off still
 * starts and stops at once.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError, errorCode } from '../http/error-response.js';
import { timerEnabled, timersHeld } from './flag-gate.js';

export const CONTAINER = 'admin_config';
export const DOC_ID = 'timer_switches';
const TRIES = 4;

const entry = (flag, timer, [name, about, every]) => Object.freeze({ flag, timer, name, about, every });

/** The timers on the Setup tab, in the order it shows them, with the words it uses. */
export const SWITCHES = Object.freeze([
  entry('COLLECT_BEE_NOTES', 'collectBeeNotes', ['Collect Bee voice notes', 'New voice notes go to your Second Brain inbox.', 'Every 30 minutes']),
  entry('SYNC_SEARCH_CONSOLE', 'syncSearchConsole', ['Ask Google how the site is doing', 'Fills the Search insights page.', 'Twice a day']),
  entry('BUILD_WEEKLY_NEWSLETTER', 'buildWeeklyNewsletter', ['Prepare the weekly newsletter', 'Puts a draft together for you. It never sends one.', 'Every Monday']),
  entry('SYNC_RSS_FEEDS', 'syncRssFeeds', ['Look for news to write about', 'Reads the news feeds you follow.', 'Every 2 hours']),
  entry('FETCH_BLOG_LISTINGS', 'fetchBlogListings', ['Look for new blog posts', 'Reads the blogs that have no feed.', 'Every 6 hours']),
  entry('FETCH_PODCAST_FEEDS', 'fetchPodcastFeeds', ['Look for new podcast episodes', 'Reads the podcasts you follow.', 'Every 2 hours']),
  entry('CHECK_LIVE_LINKS', 'checkLiveLinks', ['Check the site’s links', 'Finds links on your pages that no longer open.', 'Every Monday']),
]);

const isSwitch = (flag) => SWITCHES.some((one) => one.flag === flag);

export class SwitchBusyError extends AuthoredError {
  constructor() {
    super('The switches are being changed somewhere else right now. Try again in a moment.', { code: 'CONFLICT', status: 409 });
  }
}

const empty = () => ({ id: DOC_ID, configScope: ADMIN_CONFIG_PARTITION, docType: DOC_ID, switches: {} });

async function readSwitches(store) {
  const doc = await store.readDoc(CONTAINER, DOC_ID, ADMIN_CONFIG_PARTITION);
  return doc ? { ...empty(), ...doc } : empty();
}

/** The owner's choice for one timer, or its flag where there is none yet. */
const chosen = (doc, flag, env) => doc.switches?.[flag]?.on ?? env[`FEATURE_FLAG_${flag}`] === 'true';

/**
 * Whether a timer should do its work now. A timer that is not on the list
 * is decided by its flag alone and reads nothing.
 *
 * When the document cannot be read, the flag decides: a database that is
 * down for a minute neither stops the timers nor starts one Terraform has off.
 *
 * @param {string} flag - the flag's name without FEATURE_FLAG_
 * @param {{ store: object, env?: NodeJS.ProcessEnv, log?: object }} deps
 * @returns {Promise<boolean>}
 */
export async function timerIsOn(flag, { store, env = process.env, log = {} }) {
  if (timersHeld(env)) return false;
  if (!isSwitch(flag)) return timerEnabled(flag, env);
  try {
    return chosen(await readSwitches(store), flag, env);
  } catch (error) {
    log.warn?.(`[${flag}] the owner's switch could not be read (${errorCode(error)}), so its flag decides`);
    return timerEnabled(flag, env);
  }
}

/** The list as the page shows it. `held` is the master switch: nothing runs while it is true. */
const present = (doc, env) => ({
  held: timersHeld(env),
  switches: SWITCHES.map(({ flag, name, about, every }) => ({
    id: flag,
    name,
    about,
    every,
    on: chosen(doc, flag, env),
    changedAt: doc.switches?.[flag]?.at ?? null,
  })),
});

export const listSwitches = async (store, env = process.env) => present(await readSwitches(store), env);

/** Turn one timer on or off. It counts from the timer's next run. */
export async function setSwitch({ store, id, on, now = () => new Date(), env = process.env }) {
  if (typeof on !== 'boolean' || !isSwitch(id)) {
    throw new AuthoredError('There is no such switch on this page.', { code: 'INVALID', status: 400 });
  }
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const { _etag: etag, ...current } = await readSwitches(store);
    const next = { ...current, switches: { ...current.switches, [id]: { on, at: now().toISOString() } } };
    try {
      if (etag) await store.replaceDocIfMatch(CONTAINER, { ...next, _etag: etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
      else await store.createDoc(CONTAINER, next);
      return present(next, env);
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new SwitchBusyError();
}
