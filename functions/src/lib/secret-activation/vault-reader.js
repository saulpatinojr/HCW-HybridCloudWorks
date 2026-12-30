/**
 * vault-reader.js — read one saved secret out of Key Vault, for "Activate
 * now" and for nothing else (ADR 0059).
 *
 * ## Why this exists beside a module that promises not to read
 *
 * `secret-vault.js` can only write. That keeps the Keys tab's promise that a
 * pasted key cannot be pulled back out, and it stays as it is. But a key that
 * is saved and waiting cannot be checked, or put to use, by code that never
 * sees it, so activation needs this one reader.
 *
 * It adds no permission. The app's identity has held `Key Vault Secrets User`
 * (read) on this vault from the start, because that is how Azure turns a
 * `@Microsoft.KeyVault(…)` reference into a value (`infra/keyvault.tf`,
 * `func_kv_secrets`). What changes is that code now uses it, so:
 *
 *   - only `secret-activation/` imports this file (a test holds that);
 *   - the name must be in the catalogue, so nothing else can be asked for;
 *   - the value goes to the provider's check and to `process.env`, which is
 *     where the platform would have put it. Never to an answer, a log line,
 *     an audit row or the database;
 *   - nothing here runs while the workflow's switch is off.
 */
import { DefaultAzureCredential } from '@azure/identity';

import { withStatus } from '../http/error-response.js';
import { findBySecretName } from '../secret-catalog.js';
import { VAULT_API_VERSION, vaultBaseUrl, versionFromId } from '../secret-vault.js';

const VAULT_SCOPE = 'https://vault.azure.net/.default';
const READ_TIMEOUT_MS = 10_000;
/** Far more pages than any secret has; a bound, so a bad answer cannot loop. */
const MAX_VERSION_PAGES = 10;

let cachedCredential = null;

/** The next page is followed only within this vault: the request carries a token. */
function nextPage(body, origin) {
  const next = typeof body?.nextLink === 'string' && body.nextLink ? body.nextLink : null;
  return next && new URL(next).origin === origin ? next : null;
}

/** The enabled ones among Key Vault's `items` made before `version`, newest first. */
function olderThan(items, version) {
  const usable = items
    .filter((item) => item?.attributes?.enabled !== false)
    .map((item) => ({ version: versionFromId(item?.id), created: Number(item?.attributes?.created) || 0 }))
    .sort((a, b) => b.created - a.created);
  const at = usable.findIndex((item) => item.version === version);
  return at < 0 ? [] : usable.slice(at + 1).map((item) => item.version);
}

/**
 * @param {object} [deps]
 * @param {Record<string, string|undefined>} [deps.env]
 * @param {typeof fetch} [deps.fetch]
 * @param {{ getToken: Function }|null} [deps.credential]
 */
export function createVaultReader({ env = process.env, fetch: fetchImpl = globalThis.fetch, credential = null } = {}) {
  async function get(url, name) {
    const azure = credential ?? (cachedCredential ??= new DefaultAzureCredential());
    const token = await azure.getToken(VAULT_SCOPE);
    if (!token?.token) throw new Error('Could not acquire a Key Vault token');
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: { Authorization: `Bearer ${token.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!response.ok) {
      // The name and the status only: the body of a secret read is not quoted, whatever it holds.
      throw withStatus(new Error(`Key Vault refused to read ${name}: HTTP ${response.status}`), response.status);
    }
    return response.json();
  }

  function secretUrl(name, rest = '') {
    if (!findBySecretName(name)) throw new Error('Only a secret in the catalogue may be read');
    return `${vaultBaseUrl(env)}secrets/${encodeURIComponent(name)}${rest}?api-version=${VAULT_API_VERSION}`;
  }

  return {
    /** One secret's value: the newest version, or the one named. */
    async read(name, version = null) {
      const body = await get(secretUrl(name, version ? `/${encodeURIComponent(version)}` : ''), name);
      return { value: typeof body?.value === 'string' ? body.value : '', version: versionFromId(body?.id) };
    },

    /** Usable versions older than `version`, newest first. Lists versions; reads no value. */
    async olderVersions(name, version) {
      const origin = new URL(vaultBaseUrl(env)).origin;
      const found = [];
      let url = secretUrl(name, '/versions');
      for (let page = 0; url && page < MAX_VERSION_PAGES; page += 1) {
        const body = await get(url, name);
        found.push(...(Array.isArray(body?.value) ? body.value : []));
        url = nextPage(body, origin);
      }
      return olderThan(found, version);
    },
  };
}
