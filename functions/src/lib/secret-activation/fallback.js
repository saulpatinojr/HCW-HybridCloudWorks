/**
 * fallback.js — which older key to use when a service refuses the saved one
 * (ADR 0059, item 4). Reads and asks; changes nothing.
 */
import { findBySecretName } from '../secret-catalog.js';

/** The environment a check runs with: the worker's own, with these values in place of its keys. */
export const withValues = (env, values) => ({
  ...env,
  ...Object.fromEntries(Object.entries(values).map(([secret, { value }]) => [findBySecretName(secret).setting, value])),
});

/** How far back to look for a key that works, and when to stop starting new checks (the edge gives up at 100 s). */
const OLDER_VERSIONS = 5;
const MAX_TRIES = 8;
const LAST_TRY_MS = 45_000;

/** Steps back to try, nearest first: [1], [2] … for one key; [1,0], [0,1], [1,1] … for a pair. */
function stepsBack(lengths) {
  let all = [[]];
  for (const length of lengths) {
    all = all.flatMap((steps) => Array.from({ length }, (_, step) => [...steps, step]));
  }
  const total = (steps) => steps.reduce((sum, step) => sum + step, 0);
  // Of two equally near, the pressed key steps back first: it is the likelier wrong one.
  return all.filter(total).sort((a, b) => total(a) - total(b) || b[0] - a[0]);
}

/** What to try, in order: each entry maps a secret to `{ value, version }`, with the ones that stepped back named. */
async function* candidates(reader, refused) {
  const names = Object.keys(refused);
  const versions = {};
  for (const secret of names) {
    const older = await reader.olderVersions(secret, refused[secret].version);
    versions[secret] = [refused[secret].version, ...older.slice(0, OLDER_VERSIONS)];
  }
  const found = new Map();
  const read = async (secret, version) => {
    const key = `${secret}/${version}`;
    if (!found.has(key)) found.set(key, await reader.read(secret, version));
    return found.get(key);
  };
  const tries = stepsBack(names.map((secret) => versions[secret].length)).slice(0, MAX_TRIES);
  for (const steps of tries) {
    const older = {};
    for (const [index, secret] of names.entries()) {
      if (steps[index]) older[secret] = await read(secret, versions[secret][steps[index]]);
    }
    yield older;
  }
}

/**
 * The older versions to use instead of refused ones: the nearest the service
 * accepts. When it stops answering, the one it could not judge, marked
 * `works: false`: a worker takes that only in place of the refused key
 * itself. Null when there is none. Only keys that step back are in `values`.
 */
export async function olderToHold({ env, reader, runCheck }, check, refused, started) {
  try {
    for await (const values of candidates(reader, refused)) {
      if (Date.now() - started > LAST_TRY_MS) return null;
      const { outcome } = await runCheck(check, withValues(env, { ...refused, ...values }));
      if (outcome !== 'rejected') return { values, works: outcome === 'valid' };
    }
  } catch {
    // Holding an older key is a bonus. Failing to must not hide that the new one was refused.
  }
  return null;
}
