/**
 * The worker's settings, read once at start (the job contract, section 6, step 1).
 *
 * They come from a small JSON file on the worker's computer, and an environment
 * variable of the same meaning wins over the file. Nothing here is a secret: the
 * worker token and the local model's key are read from the operating system's
 * protected credential store (credentials.js), never from this file.
 *
 * Two rules are checked here and stop the worker before it does anything:
 *
 *  - The local model's address must be the worker's own computer: the host is
 *    `localhost`, `127.0.0.1` or `::1`, nothing else (ADR 0052, section 6). A model
 *    server can often be set to listen on the whole local network; this design
 *    does not use that, and refusing makes the mistake loud instead of silent.
 *    `localhost` is also looked up, and refused unless every address it gives is
 *    a loopback one (an edited hosts file could point it elsewhere).
 *  - The site's address must be HTTPS. Plain HTTP is refused, even to this
 *    computer, unless the test-only setting HCW_AGENTIC_TEST_ALLOW_HTTP_SITE=1 is
 *    set, and then only to the literal 127.0.0.1 or [::1] (never "localhost",
 *    which a hosts file could point elsewhere). The token travels to this address.
 *
 * Neither address may carry a user name or password, a query or a fragment.
 */
import { lookup } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SITE_URL, POLL_IDLE_MAX_MS, POLL_IDLE_MS } from './constants.js';

export class ConfigError extends Error {}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** How long one model call may take at most. Well inside the 30 minutes a job may stay claimed. */
export const DEFAULT_MODEL_TIMEOUT_MS = 20 * 60_000;
const MAX_MODEL_TIMEOUT_MS = 25 * 60_000;

/** The folder that holds the config file and the log, per operating system. */
export function defaultHome(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    return join(base, 'HCW', 'agentic-worker');
  }
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'hcw-agentic-worker');
}

/** Where the config file is: HCW_AGENTIC_CONFIG, or config.json in the worker's folder. */
export const configPath = (env = process.env, platform = process.platform) =>
  env.HCW_AGENTIC_CONFIG || join(defaultHome(env, platform), 'config.json');

/** True for an IPv4 address in 127.0.0.0/8, or the IPv6 loopback ::1. */
export function isLoopbackAddress(address) {
  if (address === '::1') return true;
  if (/^::ffff:127\./i.test(address)) return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address);
}

function parseUrl(value, what) {
  if (typeof value !== 'string' || value.trim() === '') throw new ConfigError(`${what} is not set.`);
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConfigError(`${what} is not a web address.`);
  }
  if (url.username || url.password) throw new ConfigError(`${what} must not hold a user name or password.`);
  if (url.search || url.hash) throw new ConfigError(`${what} must not have a ? or # part.`);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ConfigError(`${what} must start with http:// or https://.`);
  return url;
}

/** The address with no slash at the end, so paths can be added after it. */
const trimmed = (url) => url.href.replace(/\/+$/, '');

/**
 * The local model's base URL, refused unless its host is the worker's own computer.
 * Returns the address without a trailing slash (it should end in /v1).
 */
export function checkModelUrl(value) {
  const url = parseUrl(value, 'The local model address (modelUrl)');
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new ConfigError(
      'The local model address (modelUrl) must be this computer: its host must be localhost, 127.0.0.1 or [::1]. ' +
        'The worker will not send jobs to another machine.'
    );
  }
  return trimmed(url);
}

/** The environment variable that lets the tests use a plain-HTTP site on 127.0.0.1. Never for real use. */
export const TEST_ALLOW_HTTP_SITE_ENV = 'HCW_AGENTIC_TEST_ALLOW_HTTP_SITE';

/** Literal loopback addresses, which need no lookup. */
const LITERAL_LOOPBACK = new Set(['127.0.0.1', '[::1]']);

/**
 * The site's API base, refused unless it is HTTPS. With `allowHttpLoopback` (the
 * test-only setting), plain HTTP to the literal 127.0.0.1 or [::1] is accepted.
 */
export function checkSiteUrl(value, { allowHttpLoopback = false } = {}) {
  const url = parseUrl(value, 'The site address (siteUrl)');
  if (url.protocol === 'https:') return trimmed(url);
  if (allowHttpLoopback && LITERAL_LOOPBACK.has(url.hostname)) return trimmed(url);
  throw new ConfigError('The site address (siteUrl) must start with https://.');
}

/**
 * Refuse `localhost` when the computer resolves it to anything but a loopback
 * address. A literal 127.0.0.1 or [::1] needs no lookup.
 */
export async function checkLoopbackResolves(modelUrl, resolve = lookup) {
  const host = new URL(modelUrl).hostname.toLowerCase();
  if (host === 'localhost') await localhostAddresses(resolve);
}

/** Every address `localhost` resolves to; throws unless all are loopback ones. */
async function localhostAddresses(resolve) {
  let addresses;
  try {
    addresses = await resolve('localhost', { all: true });
  } catch {
    throw new ConfigError('This computer could not look up "localhost". Use 127.0.0.1 in modelUrl instead.');
  }
  if (!addresses.length || !addresses.every((a) => isLoopbackAddress(a.address))) {
    throw new ConfigError('"localhost" does not point at this computer here. Use 127.0.0.1 in modelUrl instead.');
  }
  return addresses;
}

/**
 * The model's base URL with its host replaced by the address it was checked to be,
 * so the call connects to exactly that address and a later lookup cannot send it
 * elsewhere. A literal 127.0.0.1 or [::1] is used as it is; `localhost` is looked
 * up and refused unless every address is a loopback one, and the first is used.
 * Run before every call to the model, not only at start.
 */
export async function pinnedModelUrl(modelUrl, resolve = lookup) {
  const url = new URL(modelUrl);
  if (url.hostname.toLowerCase() !== 'localhost') return trimmed(url);
  const [first] = await localhostAddresses(resolve);
  url.hostname = first.address.includes(':') ? `[${first.address}]` : first.address;
  return trimmed(url);
}

function wholeNumber(value, what, { min, max, fallback }) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ConfigError(`${what} must be a whole number from ${min} to ${max}.`);
  return n;
}

function readFileSettings(path, readFile) {
  let text;
  try {
    text = readFile(path, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw new ConfigError(`The config file could not be read (${error?.code || 'error'}).`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ConfigError('The config file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ConfigError('The config file must hold one JSON object.');
  return parsed;
}

/**
 * The settings, checked. Throws ConfigError with a plain sentence when one is wrong.
 *
 * @param {{ env?: object, platform?: string, readFile?: Function }} [options]
 */
export function loadConfig({ env = process.env, platform = process.platform, readFile = readFileSync } = {}) {
  const path = configPath(env, platform);
  const file = readFileSettings(path, readFile);
  const pick = (envName, key) => (env[envName] !== undefined && env[envName] !== '' ? env[envName] : file[key]);

  const model = pick('HCW_AGENTIC_MODEL', 'model');
  if (model !== undefined && (typeof model !== 'string' || model.trim() === '' || model.length > 200)) {
    throw new ConfigError('model must be the model name your model server uses (up to 200 characters).');
  }
  const pollIdleMs = wholeNumber(pick('HCW_AGENTIC_POLL_IDLE_MS', 'pollIdleMs'), 'pollIdleMs', {
    min: POLL_IDLE_MS,
    max: 3_600_000,
    fallback: POLL_IDLE_MS,
  });
  const pollIdleMaxMs = wholeNumber(pick('HCW_AGENTIC_POLL_IDLE_MAX_MS', 'pollIdleMaxMs'), 'pollIdleMaxMs', {
    min: pollIdleMs,
    max: 3_600_000,
    fallback: Math.max(POLL_IDLE_MAX_MS, pollIdleMs),
  });

  return Object.freeze({
    configPath: path,
    siteUrl: checkSiteUrl(pick('HCW_AGENTIC_SITE_URL', 'siteUrl') ?? DEFAULT_SITE_URL, { allowHttpLoopback: env[TEST_ALLOW_HTTP_SITE_ENV] === '1' }),
    modelUrl: checkModelUrl(pick('HCW_AGENTIC_MODEL_URL', 'modelUrl')),
    model: model === undefined ? null : model.trim(),
    logPath: pick('HCW_AGENTIC_LOG_PATH', 'logPath') || join(defaultHome(env, platform), 'worker.log'),
    pollIdleMs,
    pollIdleMaxMs,
    modelTimeoutMs: wholeNumber(pick('HCW_AGENTIC_MODEL_TIMEOUT_MS', 'modelTimeoutMs'), 'modelTimeoutMs', {
      min: 10_000,
      max: MAX_MODEL_TIMEOUT_MS,
      fallback: DEFAULT_MODEL_TIMEOUT_MS,
    }),
  });
}
