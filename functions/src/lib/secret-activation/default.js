/**
 * default.js — "Activate now" wired to the real database, vault and
 * environment. One set per worker, because what was put into THIS worker is
 * what every caller has to agree on.
 */
import { getDefaultGuard } from '../auth/default-guard.js';
import { processStartedAt } from '../admin-secrets.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../cosmos-client.js';
import { activationFacts, createActivationHandlers } from './handlers.js';
import { readActivationSwitch } from './store.js';
import { createVaultReader } from './vault-reader.js';
import { createWorkerKeys } from './worker.js';

// upsertDoc is for the audit row only; the state and the switch are written under their ETags.
const store = { readDoc, createDoc, replaceDocIfMatch, upsertDoc };
const reader = createVaultReader();

export const workerKeys = createWorkerKeys({ store, env: process.env, reader });

export const activationHandlers = () =>
  createActivationHandlers({
    guard: getDefaultGuard(),
    store,
    reader,
    worker: workerKeys,
    startedAt: () => processStartedAt(),
  });

/** What the Keys tab's own route needs (admin-secrets.js). */
export const keysTabActivation = () => ({
  readSwitch: () => readActivationSwitch(store),
  worker: workerKeys,
  facts: activationFacts,
});
