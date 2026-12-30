/**
 * checks.js — ask the service itself whether a saved key works, before the
 * site starts using it.
 *
 * Every check is the call the site's own Test for that service makes, run
 * with an environment in which the saved value stands in for the one in use.
 * So nothing new is asked of any service, and a pass here means what a pass
 * on the Services tab means.
 *
 * A check answers one of four things, and only the first two are a verdict:
 *
 *   valid        the service accepted it
 *   rejected     the service refused it
 *   unreachable  no verdict: a timeout, a limit, or the service's own fault.
 *                Nothing is changed, because nothing was learned.
 *   incomplete   it needs another key or setting that is not saved yet
 *
 * A key with no check here (`checkFor` gives null) is activated on its shape
 * alone, and the page says that no service confirmed it.
 *
 * Every sentence is written here. A service's own words never reach one: some
 * of these calls carry the key in the address, and an answer can quote it.
 */
import { createAiRouter, readKey } from '../ai/router.js';
import { TEST_MAX_TOKENS } from '../ai/proxy.js';
import { errorCode } from '../http/error-response.js';
import { PROBES, answerProbe, assertUrlSafe } from '../integrations/connection-probe.js';
import { readCoderConfig } from '../labs/coder-api.js';
import { verifyStatusToken } from '../labs/coder-status.js';
import { TURNSTILE_SITEVERIFY_URL } from '../labs/public-lock.js';
import { readSubscription } from '../listen-and-learn/speech/elevenlabs-account.js';
import { findBySecretName, settingToSecret } from '../secret-catalog.js';
import { PUBLER_API_BASE_URL } from '../timers/publer-client.js';

const TIMEOUT_MS = 15_000;
/** Two of these can run in one request (the new key, then the one before it), inside the edge's 100 s. */
const AI_TIMEOUT_MS = 30_000;

const verdict = (outcome, sentence, status = null) => ({ outcome, sentence, status });
const valid = (service) => verdict('valid', `${service} accepted the key.`);
const refusedBy = (service, status) =>
  verdict('rejected', `${service} refused the key (HTTP ${status}).`, status);
const noAnswer = (service, why) =>
  verdict('unreachable', `${service} could not check the key just now (${why}).`);

/** Statuses that say "not this credential". 429 and 5xx never do. */
const REFUSALS = new Set([401, 403]);

/**
 * The probes whose service says it another way. A status left out of a set
 * means something else there, so it is no verdict: YouTube's 403 can be the
 * day's quota, Community Days' is "not approved yet", Qlty's depends on the
 * project, and a 404 from Cloudflare is the zone's id.
 */
const PROBE_REFUSALS = {
  telegram: new Set([401, 404]),
  podbean: new Set([400, 401, 403]),
  aikido: new Set([400, 401, 403]),
  tailscale: new Set([400, 401, 403]),
  youtube: new Set([400, 401]),
  communityDays: new Set([401]),
  qlty: new Set([401]),
};

function judge(service, status, refusals = REFUSALS) {
  if (status >= 200 && status < 300) return valid(service);
  return refusals.has(status) ? refusedBy(service, status) : noAnswer(service, `HTTP ${status}`);
}

/** One GET or POST to a fixed address, judged by its status or by `read(body)`. */
async function ask(service, fetchImpl, url, init, { refusals, read } = {}) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (read && response.ok) return read(await response.json());
  } catch (error) {
    // The code only: a transport error can quote the address, and an address here can hold a key.
    return noAnswer(service, errorCode(error?.cause ?? error));
  }
  return judge(service, response.status, refusals);
}

/** The Test button's own probe. Its answers are already redacted and written by the site. */
function probeCheck(name) {
  const { service, settings } = PROBES[name];
  const refusals = PROBE_REFUSALS[name] ?? REFUSALS;
  return {
    service,
    settings,
    async run({ env, fetch: fetchImpl }) {
      const quiet = () => {};
      const answer = await answerProbe(
        { body: { probe: name }, env, fetchImpl, readKey },
        null,
        { log: quiet, warn: quiet, error: quiet, info: quiet }
      );
      const body = JSON.parse(answer.body);
      if (body.ok) return valid(service);
      if (body.code === 'INTEGRATION_NOT_CONFIGURED') return verdict('incomplete', body.error);
      return verdict(refusals.has(body.status) ? 'rejected' : 'unreachable', body.error, body.status ?? null);
    },
  };
}

/** One short question to the model, as the AI provider Test asks. */
function aiCheck(provider, service, setting) {
  return {
    service,
    settings: [setting],
    async run({ env, fetch: fetchImpl }) {
      const router = createAiRouter({ env, fetch: fetchImpl, log: { warn: () => {} } });
      try {
        await router.callProvider({
          provider,
          model: null,
          prompt: 'Reply with the single word: ok',
          maxTokens: TEST_MAX_TOKENS,
          timeoutMs: AI_TIMEOUT_MS,
        });
        return valid(service);
      } catch (error) {
        const status = Number(error?.status);
        // Google answers 400, not 401, for a key it does not know.
        const badKey = status === 400 && /api[ _-]?key/i.test(String(error?.message ?? ''));
        if (status === 401 || status === 403 || badKey) return refusedBy(service, status);
        return noAnswer(service, errorCode(error));
      }
    },
  };
}

const publer = {
  service: 'Publer',
  settings: ['PUBLER_API_KEY', 'PUBLER_WORKSPACE_ID'],
  async run({ env, fetch: fetchImpl }) {
    const answer = await ask('Publer', fetchImpl, `${PUBLER_API_BASE_URL}/accounts`, {
      headers: {
        Authorization: `Bearer-API ${readKey(env, 'PUBLER_API_KEY')}`,
        'Publer-Workspace-Id': readKey(env, 'PUBLER_WORKSPACE_ID'),
        Accept: 'application/json',
      },
    });
    // Measured, not documented (publer-client.js): 401 is the workspace id, 403 the key.
    if (answer.status === 401) return { ...answer, sentence: 'Publer refused the workspace ID (HTTP 401).' };
    return answer;
  },
};

const linkie = {
  service: 'Linkie',
  settings: ['LINKIE_API_KEY'],
  run: ({ env, fetch: fetchImpl }) =>
    ask('Linkie', fetchImpl, `${env.LINKIE_API_BASE_URL || 'https://app.linkie.bio/api/v1'}/pages`, {
      headers: { Authorization: `Bearer ${readKey(env, 'LINKIE_API_KEY')}`, Accept: 'application/json' },
    }),
};

const elevenLabs = {
  service: 'ElevenLabs',
  settings: ['ELEVENLABS_API_KEY'],
  async run({ env, fetch: fetchImpl }) {
    try {
      const key = readKey(env, 'ELEVENLABS_API_KEY');
      // One try: this module's retries would outlast the page's wait.
      const onceOnly = (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      await readSubscription({ key, fetchImpl: onceOnly, useCache: false });
      return valid('ElevenLabs');
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        return verdict(
          'rejected',
          `ElevenLabs refused the key (HTTP ${error.status}). It must be a working key with the User → Read permission.`,
          error.status
        );
      }
      return noAnswer('ElevenLabs', errorCode(error));
    }
  },
};

const telegramChat = {
  service: 'Telegram',
  settings: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
  run({ env, fetch: fetchImpl }) {
    let token;
    try {
      token = assertUrlSafe(readKey(env, 'TELEGRAM_BOT_TOKEN'));
    } catch {
      return verdict('rejected', 'The Telegram bot token has characters that cannot be used in an address.');
    }
    const chat = encodeURIComponent(readKey(env, 'TELEGRAM_CHAT_ID'));
    // 400 is "chat not found"; 401 and 404 are the bot's token.
    return ask('Telegram', fetchImpl, `https://api.telegram.org/bot${token}/getChat?chat_id=${chat}`, {}, {
      refusals: new Set([400, 401, 403, 404]),
    });
  },
};

const googleBilling = {
  service: 'Google Cloud Billing',
  settings: ['GCP_BILLING_API_KEY'],
  run: ({ env, fetch: fetchImpl }) =>
    ask(
      'Google Cloud Billing',
      fetchImpl,
      `https://cloudbilling.googleapis.com/v1/services?pageSize=1&key=${encodeURIComponent(readKey(env, 'GCP_BILLING_API_KEY'))}`,
      {},
      // Google answers 400 for a key it does not know.
      { refusals: new Set([400, 401, 403]) }
    ),
};

/**
 * Cloudflare's check of a visitor's token, sent a token that cannot be real.
 * It judges the secret first, so the only question is what it complains about.
 */
const turnstile = {
  service: 'Cloudflare Turnstile',
  settings: ['TURNSTILE_SECRET_KEY'],
  run: ({ env, fetch: fetchImpl }) =>
    ask(
      'Cloudflare Turnstile',
      fetchImpl,
      TURNSTILE_SITEVERIFY_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          secret: readKey(env, 'TURNSTILE_SECRET_KEY'),
          response: 'activation-check',
        }).toString(),
      },
      {
        read: (body) => {
          const codes = Array.isArray(body?.['error-codes']) ? body['error-codes'] : [];
          if (codes.some((code) => /-input-secret$/.test(code))) {
            return verdict('rejected', 'Cloudflare Turnstile does not know this secret.');
          }
          return codes.includes('invalid-input-response')
            ? valid('Cloudflare Turnstile')
            : noAnswer('Cloudflare Turnstile', 'an answer the site does not recognise');
        },
      }
    ),
};

const coderToken = {
  service: 'Coder',
  settings: ['CODER_URL', 'CODER_STATUS_TOKEN'],
  async run({ env, fetch: fetchImpl }) {
    const config = readCoderConfig(env);
    if (!config) return verdict('incomplete', 'The Coder address is not set, or is not an https address.');
    // The same checks a token from the lab host has to pass before it is stored.
    let unreachable = null;
    const watched = async (url, init) => {
      try {
        const response = await fetchImpl(url, init);
        if (response.status === 429 || response.status >= 500) unreachable = `HTTP ${response.status}`;
        return response;
      } catch (error) {
        unreachable = errorCode(error?.cause ?? error);
        throw error;
      }
    };
    const answer = await verifyStatusToken({ fetchImpl: watched, config, token: config.token });
    if (answer.ok) return valid('Coder');
    return unreachable ? noAnswer('Coder', unreachable) : verdict('rejected', `${answer.reason}.`);
  },
};

const CHECKS = [
  ...Object.keys(PROBES).map(probeCheck),
  aiCheck('gemini', 'Google Gemini', 'GEMINI_API_KEY'),
  aiCheck('anthropic', 'Anthropic', 'ANTHROPIC_API_KEY'),
  aiCheck('openai', 'OpenAI', 'OPENAI_API_KEY'),
  aiCheck('nvidia', 'NVIDIA', 'NVIDIA_API_KEY'),
  publer,
  linkie,
  elevenLabs,
  googleBilling,
  turnstile,
  coderToken,
  // After the bot's own probe, so a new bot token is judged by getMe alone.
  telegramChat,
];

/** The check for one catalogue secret, or null when no service can be asked about it. */
export function checkFor(secretName) {
  const setting = findBySecretName(secretName)?.setting;
  return CHECKS.find((check) => check.settings.includes(setting)) ?? null;
}

/** Two halves of one credential that no service here can check. Half of one alone never works. */
const UNCHECKED_PAIRS = [
  ['AWS-ACCESS-KEY-ID', 'AWS-SECRET-ACCESS-KEY'],
  ['PLAUD-EMBEDDED-CLIENT-ID', 'PLAUD-EMBEDDED-API-KEY'],
];

/** The other Key Vault secrets a key goes together with: a client id's secret, for one. */
export function checkedWith(secretName) {
  const pair = UNCHECKED_PAIRS.find((names) => names.includes(secretName));
  if (pair) return pair.filter((name) => name !== secretName);
  return (checkFor(secretName)?.settings ?? [])
    .map(settingToSecret)
    .filter((name) => name && name !== secretName && findBySecretName(name));
}
