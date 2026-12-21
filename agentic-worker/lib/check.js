/**
 * `check`: is this computer ready to run the worker? It looks at each thing in
 * turn and says, in one line each, what it found:
 *
 *  1. the settings file can be read, and the local model's address is this computer;
 *  2. a worker token is stored, and has the right shape (its value is never shown);
 *  3. the local model server answers, and which model the worker will use;
 *  4. the site answers, and accepts the token.
 *
 * Step 4 must not take a job, so it does not claim. It sends a heartbeat for a job
 * id no real job can have. The site checks the token first: a refused token
 * answers 401, an accepted one answers 404 (no such job). It counts as one request
 * against the token's limit of 30 a minute and changes nothing on the site. The
 * card's "Last seen" is not updated by it; that happens at the worker's first claim.
 */
import { checkLoopbackResolves } from './config.js';

/** A job id of the site's shape that no job has (a real one ends in a SHA-256 prefix). */
export const PROBE_JOB_ID = 'aj-workercheck-00000000000000000000000000000000';
export const PROBE_LEASE_ID = 'worker-check';

/** Choose the model: the one set in the config, or the only one the server lists. */
export function chooseModel(configured, ids) {
  if (configured) return { model: configured };
  if (ids.length === 1) return { model: ids[0] };
  if (ids.length === 0) return { problem: 'The model server lists no model. Load one, or set "model" in the config file.' };
  // The names the server gives are shown so the owner can copy one; at most ten, each cut to 100 characters.
  const names = ids.slice(0, 10).map((id) => id.slice(0, 100)).join(', ');
  return { problem: `The model server lists ${ids.length} models (${names}). Set "model" in the config file to the one to use.` };
}

/*
 * The steps. Each takes `out`, which has `pass(text)` and `fail(text)`, and the
 * parts it needs. A step never throws.
 */
async function checkAddress(out, config, resolve) {
  try {
    await checkLoopbackResolves(config.modelUrl, resolve);
    out.pass(`The local model address is this computer: ${config.modelUrl}`);
  } catch (error) {
    out.fail(error.message);
  }
}

/** Returns the stored token, or null. */
async function checkToken(out, store) {
  try {
    const token = await store.readToken();
    if (token) out.pass('A worker token is stored (its value is not shown).');
    else out.fail('No worker token is stored. Run the store-token command.');
    return token;
  } catch (error) {
    out.fail(error.message);
    return null;
  }
}

async function checkModel(out, config, makeModel) {
  try {
    const { status, ids } = await makeModel(config.model || 'unknown').listModels();
    if (status < 200 || status >= 300) {
      out.fail(`The local model server answered ${status} to its list of models. Check its address and its key.`);
      return;
    }
    const chosen = chooseModel(config.model, ids);
    if (chosen.model) out.pass(`The local model server answers. Model used: ${chosen.model}`);
    else out.fail(chosen.problem);
  } catch {
    out.fail(`The local model server did not answer at ${config.modelUrl}. Start it, or correct modelUrl.`);
  }
}

/** What each answer to the probe means. */
const SITE_ANSWERS = {
  404: (config) => ({ ok: true, text: `The site answers at ${config.siteUrl} and accepts the token.` }),
  401: () => ({ text: 'The site refused the token. Make a new one on the Agentic AI card (Replace), then run store-token.' }),
  429: () => ({ text: 'The site says too many requests: wait a minute and run check again.' }),
  0: (config, answer) => ({ text: `The site did not answer at ${config.siteUrl} (${answer.code}). Check the internet connection.` }),
};

async function checkSite(out, config, makeSite, token) {
  const answer = await makeSite(async () => token).heartbeat(PROBE_JOB_ID, PROBE_LEASE_ID);
  const meaning = SITE_ANSWERS[answer.status];
  const said = meaning
    ? meaning(config, answer)
    : { text: `The site answered ${answer.status}. If this repeats, the site may not have Agentic AI yet.` };
  if (said.ok) out.pass(said.text);
  else out.fail(said.text);
}

/**
 * @param {{ config: object, store: object, makeModel: Function, makeSite: Function, print: (line: string) => void, resolve?: Function }} deps
 * @returns {Promise<boolean>} true when every step passed
 */
export async function runCheck({ config, store, makeModel, makeSite, print, resolve }) {
  let ok = true;
  const out = {
    pass: (text) => print(`OK    ${text}`),
    fail: (text) => {
      ok = false;
      print(`FIX   ${text}`);
    },
  };
  out.pass(`Settings read from ${config.configPath}`);
  await checkAddress(out, config, resolve);
  const token = await checkToken(out, store);
  await checkModel(out, config, makeModel);
  if (token) await checkSite(out, config, makeSite, token);
  return ok;
}
