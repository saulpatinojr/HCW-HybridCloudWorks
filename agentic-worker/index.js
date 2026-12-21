#!/usr/bin/env node
/**
 * HCW Agentic AI worker (ADR 0052; docs/runbooks/agentic-ai-worker.md).
 *
 * A small program that runs on the computer where the local model runs. It dials
 * out to the site, takes one queued job at a time, sends the job's request to the
 * model on the same computer, and sends the answer back. Nothing listens for
 * connections: the site never calls this computer.
 *
 * Commands:
 *   node index.js run              take and run jobs until stopped (what the scheduled task runs)
 *   node index.js check            say whether this computer is ready, one line per thing
 *   node index.js store-token      store the worker token (typed or pasted at a hidden prompt)
 *   node index.js store-model-key  store the local model server's API key, if it uses one
 *   node index.js forget-token     delete the stored worker token
 *   node index.js forget-model-key delete the stored local model server key
 *   node index.js register-task    make and start the Windows scheduled task
 *   node index.js unregister-task  stop and remove the Windows scheduled task
 *
 * A secret is never taken from the command line, because other programs on the
 * computer can read a command line. store-token reads it from a hidden prompt, or
 * from standard input when something is piped in.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chooseModel, runCheck } from './lib/check.js';
import { ConfigError, checkLoopbackResolves, loadConfig } from './lib/config.js';
import { CredentialError, createCredentialStore, runPowerShell } from './lib/credentials.js';
import { createLogger } from './lib/log.js';
import { createModelClient } from './lib/model.js';
import { createSiteClient } from './lib/site.js';
import { registerScript, unregisterScript } from './lib/task.js';
import { createWorker } from './lib/worker.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')).version;

const say = (line) => process.stdout.write(`${line}\n`);

/** From a pipe: the first line of what is piped in. */
function readPiped(input) {
  return new Promise((resolve) => {
    let text = '';
    input.setEncoding('utf8');
    input.on('data', (chunk) => {
      text += chunk;
    });
    input.on('end', () => resolve(text.split(/\r?\n/)[0].trim()));
  });
}

/** One typed character applied to the text so far; `end` is set by Enter or Ctrl+C. */
function typed(text, ch) {
  if (ch === '\r' || ch === '\n') return { end: 'enter', text };
  if (ch === '\u0003') return { end: 'cancel', text };
  if (ch === '\u0008' || ch === '\u007f') return { text: text.slice(0, -1) };
  return { text: ch >= ' ' ? text + ch : text };
}

/** At a console: one line, with nothing shown as it is typed or pasted. */
function readHidden(input, question) {
  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    let text = '';
    const done = (end) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      process.stdout.write('\n');
      if (end === 'cancel') reject(new CredentialError('Cancelled.'));
      else resolve(text.trim());
    };
    function onData(chunk) {
      for (const ch of chunk) {
        const next = typed(text, ch);
        text = next.text;
        if (next.end) {
          done(next.end);
          return;
        }
      }
    }
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    input.on('data', onData);
  });
}

/** Read one line without showing what is typed. From a pipe, read the first line. */
const readSecret = (question) => (process.stdin.isTTY ? readHidden(process.stdin, question) : readPiped(process.stdin));

function makeClients(config, store) {
  let token;
  const getToken = async () => {
    token ??= await store.readToken().catch(() => null);
    return token;
  };
  const forgetToken = () => {
    token = undefined;
  };
  // The model key is read once per run: each read starts Windows PowerShell, and
  // the model server is asked something on every turn. store-model-key says to
  // restart the task for a new key.
  let modelKey;
  const getModelKey = () => (modelKey ??= store.readModelKey().catch(() => null));
  return {
    getToken,
    forgetToken,
    makeSite: (tokenFn = getToken) => createSiteClient({ siteUrl: config.siteUrl, getToken: tokenFn }),
    makeModel: (model) => createModelClient({ modelUrl: config.modelUrl, model, getKey: getModelKey }),
  };
}

async function run(config, store) {
  const log = createLogger({ path: config.logPath, echo: process.stdout.isTTY ? (line) => process.stdout.write(line) : null });
  try {
    await checkLoopbackResolves(config.modelUrl);
  } catch (error) {
    log.error('config-refused', { code: 'model-not-loopback' });
    throw error;
  }
  const clients = makeClients(config, store);
  if (!(await clients.getToken())) log.warn('token-missing', {});

  // The model to use: the configured one, or the only one the server lists. If
  // the server is not up yet, wait for it rather than stopping.
  let model = config.model;
  while (!model) {
    const listed = await clients
      .makeModel('unknown')
      .listModels()
      .catch(() => null);
    const chosen = listed ? chooseModel(null, listed.ids) : null;
    if (chosen?.model) model = chosen.model;
    else {
      log.warn('wait', { code: listed ? 'model-not-chosen' : 'model-not-ready', waitMs: config.pollIdleMs });
      await new Promise((resolve) => setTimeout(resolve, config.pollIdleMs));
    }
  }

  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
    process.on(name, () => {
      if (!stop.signal.aborted) log.info('worker-stopping', { reason: name });
      stop.abort();
    });
  }
  const worker = createWorker({
    site: clients.makeSite(),
    model: clients.makeModel(model),
    log,
    reported: { model, workerVersion: VERSION },
    forgetToken: clients.forgetToken,
    options: { pollIdleMs: config.pollIdleMs, pollIdleMaxMs: config.pollIdleMaxMs, modelTimeoutMs: config.modelTimeoutMs },
  });
  await worker.run(stop.signal);
}

async function runTaskScript(script, doneText) {
  if (process.platform !== 'win32') throw new CredentialError('The scheduled task is for Windows only.');
  const { code } = await runPowerShell(script);
  if (code !== 0) throw new CredentialError('Windows PowerShell could not change the scheduled task. Try again in a PowerShell window opened as yourself (not as another user).');
  say(doneText);
}

const COMMANDS = {
  run: async () => run(loadConfig(), createCredentialStore()),
  check: async () => {
    const config = loadConfig();
    const store = createCredentialStore();
    const clients = makeClients(config, store);
    const ok = await runCheck({ config, store, makeModel: clients.makeModel, makeSite: clients.makeSite, print: say });
    say(ok ? 'Ready.' : 'Not ready yet: fix the lines marked FIX, then run check again.');
    process.exitCode = ok ? 0 : 1;
  },
  'store-token': async () => {
    const token = await readSecret('Paste the worker token from the Agentic AI card, then press Enter (nothing is shown): ');
    await createCredentialStore().storeToken(token);
    say('Stored. The worker reads it at its next request; no restart is needed.');
  },
  'store-model-key': async () => {
    const key = await readSecret("Paste the local model server's API key, then press Enter (nothing is shown): ");
    await createCredentialStore().storeModelKey(key);
    say('Stored. Run register-task again so the worker restarts and reads it.');
  },
  'forget-token': async () => {
    await createCredentialStore().deleteToken();
    say('The stored worker token is deleted from this computer.');
  },
  'forget-model-key': async () => {
    await createCredentialStore().deleteModelKey();
    say('The stored local model server key is deleted from this computer.');
  },
  'register-task': async () =>
    runTaskScript(
      registerScript({ nodePath: process.execPath, scriptPath: fileURLToPath(import.meta.url), workingDirectory: HERE }),
      'The scheduled task is registered and started. It starts again each time you sign in.'
    ),
  'unregister-task': async () => runTaskScript(unregisterScript(), 'The scheduled task is stopped and removed.'),
};

async function main() {
  const name = process.argv[2] || 'help';
  const command = COMMANDS[name];
  if (!command) {
    say(`HCW Agentic AI worker ${VERSION}. Commands: ${Object.keys(COMMANDS).join(', ')}.`);
    say('See docs/runbooks/agentic-ai-worker.md.');
    process.exitCode = name === 'help' ? 0 : 2;
    return;
  }
  try {
    await command();
  } catch (error) {
    if (error instanceof ConfigError || error instanceof CredentialError) {
      say(error.message);
      process.exitCode = 1;
      return;
    }
    // Anything else: the kind of failure only, never its text, which could hold a value.
    say(`The worker stopped with an unexpected error (${error?.code || error?.name || 'unknown'}).`);
    process.exitCode = 1;
  }
}

await main();
