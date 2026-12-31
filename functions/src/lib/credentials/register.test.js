/**
 * The register's shape, and the pin that keeps its Key Vault part and the
 * Keys tab's catalogue one list (#1026).
 */
import { readFileSync } from 'node:fs';

import { describe, it, expect } from 'vitest';

import { SECRET_CATALOG } from '../secret-catalog.js';
import { AGENT_KEYS } from '../agent-content/agent-keys.js';
import { EXPECTED_UNRESOLVED } from '../expected-unresolved.js';
import { MAX_LEAD_DAYS } from '../reminders/settings.js';
import {
  HAND_ROTATION_DAYS,
  MUSE_READER_GRACE_DAYS,
  MUSE_READER_ROTATION_DAYS,
  CLAUDE_CODE_OAUTH_TOKEN_DAYS,
  CLOUDFLARE_ADMIN_TOKEN_DAYS,
  CLOUDFLARE_AUDIT_LOG_TOKEN_DAYS,
  CODER_VISITOR_TOKEN_DAYS,
  CREDENTIAL_REGISTER,
  CREDENTIAL_STORES,
  KEY_VAULT_METADATA_NAMES,
  LAB_CERTIFICATE_DAYS,
  RENEWAL,
  SWA_TOKEN_RESET_DAYS,
  findCredential,
  isCredentialStore,
  isRecordable,
  keyVaultCredentialId,
} from './register.js';
import { dueSoonDays } from './status.js';

describe('the Key Vault part is the catalogue, whole', () => {
  it('has a row for every secret the Keys tab can seed', () => {
    const inRegister = new Set(
      CREDENTIAL_REGISTER.filter((entry) => entry.store === 'key-vault').map((entry) => entry.name)
    );
    const missing = SECRET_CATALOG.map((entry) => entry.secret).filter((name) => !inRegister.has(name));
    expect(missing, 'catalogue secrets with no register row').toEqual([]);
  });

  it('has no Key Vault row the catalogue does not declare', () => {
    const catalogued = new Set(SECRET_CATALOG.map((entry) => entry.secret));
    const extra = CREDENTIAL_REGISTER.filter(
      (entry) => entry.store === 'key-vault' && !catalogued.has(entry.name)
    ).map((entry) => entry.name);
    expect(extra).toEqual([]);
  });

  it('names exactly the catalogue in its metadata, so a new or retired secret fails here', () => {
    // A secret added to the catalogue without metadata would still get a row
    // (issuer "Unknown"); this is what refuses that, and a stale row for a
    // secret the catalogue retired.
    expect([...KEY_VAULT_METADATA_NAMES].sort()).toEqual(
      SECRET_CATALOG.map((entry) => entry.secret).sort()
    );
    expect(CREDENTIAL_REGISTER.filter((entry) => entry.issuer === 'Unknown')).toEqual([]);
  });

  it.each([
    ['kv-coder-broker-token', 'CODER-BROKER-TOKEN', 'hcw-visitor-1'],
    ['kv-coder-broker-token-2', 'CODER-BROKER-TOKEN-2', 'hcw-visitor-2'],
  ])('registers %s as a hand credential, with a yearly reminder from the day its token exists (ADR 0065)', (id, secret, account) => {
    const entry = findCredential(id);
    expect(entry).toMatchObject({ name: secret, store: 'key-vault', renewal: 'hand' });
    // No reminder about a token nobody has made yet; the pull request that takes it off that list starts one.
    const waiting = EXPECTED_UNRESOLVED.has(secret.replaceAll('-', '_'));
    expect(entry.lifetimeDays).toBe(waiting ? null : CODER_VISITOR_TOKEN_DAYS);
    expect(entry.consumer).toContain(account);
    expect(entry.rotate).toContain(account);
    expect(entry.rotate).toMatch(/Integrations → Keys.*Test.*delete the old token/);
    // No `coder` live source: the lab host reports on the status token only, so
    // the register must not look for this one's expiry in that report.
    expect(entry.source).toEqual({ secret });
    const status = findCredential('kv-coder-status-token');
    expect(status.renewal).toBe('automation');
    expect(status.source).toMatchObject({ coder: 'statusToken' });
  });

  it('registers the Firecrawl key as hand-renewed, with a reminder and what really uses it (#1848)', () => {
    const entry = findCredential('kv-firecrawl-api-key');
    expect(entry).toMatchObject({
      name: 'FIRECRAWL-API-KEY',
      store: 'key-vault',
      renewal: 'hand',
      lifetimeDays: HAND_ROTATION_DAYS,
    });
    expect(entry.source).toEqual({ secret: 'FIRECRAWL-API-KEY' });
    // The blog listings and the tool server use it; nothing summarises links with it.
    expect(entry.consumer).toMatch(/blog listings/i);
    expect(entry.consumer).toMatch(/tool server/i);
    expect(entry.consumer).not.toMatch(/summar/i);
    expect(entry.rotate).toMatch(/Integrations → Keys/);
    // docs/security/credential-rotation-schedule.md gives this key the same
    // 180 days. No test reads that page from here: this CI job does not run
    // on a change to docs/security, so a test that read it could be skipped.
  });

  it('registers the Community Days key as a hand-renewed Key Vault credential with a reminder (#1823)', () => {
    const entry = findCredential('kv-community-days-api-key');
    expect(entry).toMatchObject({
      name: 'COMMUNITY-DAYS-API-KEY',
      store: 'key-vault',
      renewal: 'hand',
      // The owner read the key's expiry at the vendor on 2026-11-24: six
      // months, which is 181 days at the least, so 180 reminds a day early.
      lifetimeDays: 180,
    });
    expect(entry.source).toEqual({ secret: 'COMMUNITY-DAYS-API-KEY' });
    expect(entry.issuer).toMatch(/Community Days/);
    expect(entry.consumer).toMatch(/Speaking page/);
    // The rotation sentence says where to paste, to test, and to delete the old key.
    expect(entry.rotate).toMatch(/Integrations → Keys/);
    expect(entry.rotate).toMatch(/Test/);
    expect(entry.rotate).toMatch(/delete the old key/);
  });

  it('points each Key Vault row at its own secret_state record', () => {
    for (const entry of CREDENTIAL_REGISTER.filter((e) => e.store === 'key-vault')) {
      expect(entry.id).toBe(keyVaultCredentialId(entry.name));
      expect(entry.source.secret).toBe(entry.name);
    }
  });
});

describe('every entry', () => {
  it('has a unique id the reminders sheet can carry as credential-<id>', () => {
    const ids = CREDENTIAL_REGISTER.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // The sheet's id pattern allows 64; the prefix takes 11.
      expect(`credential-${id}`.length).toBeLessThanOrEqual(64);
    }
  });

  it('names a known store and renewal, a consumer and an issuer', () => {
    for (const entry of CREDENTIAL_REGISTER) {
      expect(isCredentialStore(entry.store), entry.id).toBe(true);
      expect(RENEWAL, entry.id).toContain(entry.renewal);
      expect(entry.name.trim(), entry.id).not.toBe('');
      expect(entry.consumer.trim(), entry.id).not.toBe('');
      expect(entry.issuer.trim(), entry.id).not.toBe('');
    }
  });

  it('carries a whole number of days or null as its rule, longer than its warning window', () => {
    for (const entry of CREDENTIAL_REGISTER) {
      if (entry.lifetimeDays !== null) {
        expect(Number.isInteger(entry.lifetimeDays), entry.id).toBe(true);
        // A reminder's lead days are the window, and the sheet caps them.
        expect(entry.lifetimeDays, entry.id).toBeGreaterThan(dueSoonDays(entry));
        expect(dueSoonDays(entry), entry.id).toBeLessThanOrEqual(MAX_LEAD_DAYS);
      }
    }
  });

  it('says how to rotate anything someone or something rotates', () => {
    for (const entry of CREDENTIAL_REGISTER.filter((e) => ['hand', 'automation'].includes(e.renewal))) {
      expect(typeof entry.rotate, entry.id).toBe('string');
      expect(entry.rotate.length, entry.id).toBeGreaterThan(10);
    }
  });

  it('is frozen, source included', () => {
    expect(Object.isFrozen(CREDENTIAL_REGISTER)).toBe(true);
    for (const entry of CREDENTIAL_REGISTER) {
      expect(Object.isFrozen(entry)).toBe(true);
      if (entry.source) expect(Object.isFrozen(entry.source)).toBe(true);
    }
  });

  it('holds no value: no field is shaped like one', () => {
    // Names and metadata only. Nothing here should look like a key, a PEM
    // or a JWT; this is the cheap check that a paste never landed in code.
    const text = JSON.stringify(CREDENTIAL_REGISTER);
    expect(text).not.toMatch(/-----BEGIN/);
    expect(text).not.toMatch(/\beyJ[A-Za-z0-9_-]{10,}/);
    expect(text).not.toMatch(/\b(sk|nvapi|ghp|gho|github_pat)[-_][A-Za-z0-9]{12,}/);
  });
});

describe('the issue’s list', () => {
  const reminderBearing = CREDENTIAL_REGISTER.filter(
    (entry) => entry.renewal === 'hand' && Number.isInteger(entry.lifetimeDays)
  )
    .map((entry) => entry.id)
    .sort();

  it('gives exactly the hand-only credentials it names a rule, and so a reminder', () => {
    expect(reminderBearing).toEqual(
      [
        'kv-anthropic-api-key',
        'kv-telegram-bot-token',
        // #1823: the Community Days developer key. It expires six months
        // after it is made (read by the owner at the vendor, 2026-11-24).
        'kv-community-days-api-key',
        // #1848: Firecrawl is a paid service; its key has no expiry at the
        // vendor, so it takes the owner's 180-day rule.
        'kv-firecrawl-api-key',
        // The Aikido API app the site reads findings with. Aikido states no
        // expiry; the 180-day rule.
        'kv-aikido-client-secret',
        // The Tailscale OAuth client the card's Test reads with (#2140).
        // Tailscale sets no expiry on an OAuth client; the 180-day rule.
        'kv-tailscale-client-secret',
        // The Agent Vault page's key (ADR 0057), made by the owner: the 180-day rule.
        'kv-agent-notes-site-key',
        // The Bee token (ADR 0058). Bee publishes no lifetime: the 180-day rule.
        'kv-bee-api-token',
        // The two visitor lab tokens (ADR 0065), made by the owner on 2026-12-31
        // to last a year.
        'kv-coder-broker-token',
        'kv-coder-broker-token-2',
        'gh-manifest-app-private-key',
        'gh-claude-code-oauth-token',
        // The DNS audit's read-only Cloudflare token: an end date at most a
        // year out, so a year is its deadline.
        'gh-cloudflare-audit-log-token',
        'gh-copilot-review-app-private-key',
        // NetworkEyes' Docker Hub token for its tag clean-up, kept by the
        // owner on 2026-12-20. Its expiry is not recorded: the 180-day rule.
        'gh-networkeyes-dockerhub-personal-token',
        'lab-coder-github-oauth-secret',
        'azure-swa-deployment-token',
        'lab-agent-certificate',
        'lab-vault-tls-certificate',
        'tfc-azure-muse-reader-secret',
        // #1905: the Networking page's token, made with a one-year expiry.
        'kv-cloudflare-admin-token',
        // #1927: the three tokens scripts/roll-cloudflare-tokens.mjs rolls.
        // Nothing schedules it, so a person runs it, on the 180-day rule.
        'tfc-azure-cloudflare-api-token',
        'tfc-lab-cloudflare-api-token',
        'lab-caddy-cloudflare-api-token',
        // One per agent key the site can hold (agent-content/agent-keys.js).
        'agent-key-koda',
        'agent-key-claude',
        'agent-key-claude-network',
        'agent-key-hermes',
        'claude-env-hcp-terraform-token',
        // TFC_TOKEN: a user API token with a one-year expiry (2026-12-15).
        'gh-tfc-token',
        // The HCP Terraform token terraform login saved on the owner's laptop (2026-12-15).
        'owner-laptop-terraform-login',
        // The Agentic AI worker token, refused by the site 180 days after it was made (2026-12-21, ADR 0052).
        'agentic-worker-token',
      ].sort()
    );
  });

  it('gives every agent key the site can hold its own hand-renewed row on the owner’s rule, never its value', () => {
    for (const key of AGENT_KEYS) {
      const row = findCredential(`agent-key-${key.id}`);
      expect(row, key.id).toBeTruthy();
      expect(row.store).toBe('site-agent-keys');
      expect(row.renewal).toBe('hand');
      expect(row.lifetimeDays).toBe(HAND_ROTATION_DAYS);
      expect(row.name).toContain(key.recordId);
      expect(row.name).toMatch(/hash/);
      expect(row.rotate).toContain(`${key.displayName} tab`);
      // The key tabs moved to the Agents page (#1905).
      expect(row.rotate).toContain('Agents page');
      expect(row.issuer).toBe(`This site (Agents → ${key.displayName} tab)`);
      expect(`${row.rotate} ${row.issuer}`).not.toContain('AI Engine');
      expect(isRecordable(row)).toBe(true);
    }
  });

  it('keeps the Claude cloud environment token in its own group, on its real 30-day expiry, without a read-only claim', () => {
    const row = findCredential('claude-env-hcp-terraform-token');
    expect(row).toBeTruthy();
    expect(row.store).toBe('claude-environment');
    expect(CREDENTIAL_STORES.some((store) => store.id === 'claude-environment')).toBe(true);
    expect(row.renewal).toBe('hand');
    // HCP Terraform's token list gave this token a 30-day expiry (2026-12-15 to 2027-01-14).
    expect(row.lifetimeDays).toBe(30);
    expect(row.name).toContain('claude-cloud-hcw-network-guy');
    // A user API token carries every right on the account: the name must not suggest less.
    expect(row.name).not.toMatch(/read[- ]only|read runs/i);
    expect(row.rotate).toContain('User settings');
    expect(row.rotate).toContain('delete the old token');
    expect(isRecordable(row)).toBe(true);
  });

  it('names TFC_TOKEN as the user token it is, on its real one-year expiry, with all seven workflows that read it', () => {
    const row = findCredential('gh-tfc-token');
    expect(row.store).toBe('github-actions');
    expect(row.renewal).toBe('hand');
    // HCP Terraform's token list: made 2026-08-30, expires 2027-08-30.
    expect(row.lifetimeDays).toBe(365);
    expect(row.issuer).toContain('user API token github-ci-plan-check');
    expect(row.issuer).toContain('full account rights');
    expect(row.issuer).not.toMatch(/team token/);
    expect(row.rotate).toContain('new user API token with an expiry');
    expect(row.rotate).toContain('delete the old token github-ci-plan-check');
    // A team token waits on the Teams feature (ADR 0005), so it is named as the better choice, not the step.
    expect(row.rotate).toContain('Teams feature (ADR 0005)');
    for (const workflow of [
      'tfc-plan-check.yml',
      'terraform-drift.yml',
      'terraform-state-backup.yml',
      'deploy-functions.yml',
      'checks-daily.yml',
      'monitor-deploy-drift.yml',
      'terraform-state-copy.yml',
    ]) {
      expect(row.consumer).toContain(workflow);
    }
    expect(isRecordable(row)).toBe(true);
  });

  it('lists the Cloudflare audit-log token as a GitHub secret only the DNS audit reads, on its one-year end date', () => {
    const row = findCredential('gh-cloudflare-audit-log-token');
    expect(row.name).toBe('CLOUDFLARE_AUDIT_LOG_TOKEN');
    // GitHub holds it and the site does not: no Key Vault row, no live date source.
    expect(row.store).toBe('github-actions');
    expect(row.source).toBeNull();
    expect(findCredential('kv-cloudflare-audit-log-token')).toBeUndefined();
    expect(row.renewal).toBe('hand');
    // "An end date at most a year out" (docs/standards/required-inputs.md, §4.3).
    expect(row.lifetimeDays).toBe(CLOUDFLARE_AUDIT_LOG_TOKEN_DAYS);
    expect(CLOUDFLARE_AUDIT_LOG_TOKEN_DAYS).toBe(365);
    expect(row.consumer).toContain('checks-daily.yml');
    expect(row.consumer).toContain('automation environment');
    expect(row.issuer).toMatch(/^Cloudflare/);
    expect(row.issuer).toContain('Account Settings Read');
    // The one line that replaces it asks for the value, so it is never typed on a command line.
    expect(row.rotate).toContain(
      'gh secret set CLOUDFLARE_AUDIT_LOG_TOKEN --env automation --repo saulpatinojr/HCW-HybridCloudWorks'
    );
    expect(row.rotate).not.toMatch(/--body|[<>]/);
    expect(row.rotate).toContain('delete the old token');
    expect(isRecordable(row)).toBe(true);
  });

  it('lists the laptop terraform login token on the owner’s computer, on its six-month expiry', () => {
    const row = findCredential('owner-laptop-terraform-login');
    expect(row.store).toBe('owner-computer');
    expect(CREDENTIAL_STORES.some((store) => store.id === 'owner-computer')).toBe(true);
    expect(row.renewal).toBe('hand');
    expect(row.lifetimeDays).toBe(180);
    expect(row.name).toContain('laptop terraform login');
    expect(row.name).toContain('full account rights');
    expect(row.rotate).toContain('terraform login');
    expect(isRecordable(row)).toBe(true);
  });

  it('uses the rules the repository states', () => {
    expect(findCredential('azure-swa-deployment-token').lifetimeDays).toBe(SWA_TOKEN_RESET_DAYS);
    expect(SWA_TOKEN_RESET_DAYS).toBe(90);
    expect(findCredential('lab-agent-certificate').lifetimeDays).toBe(LAB_CERTIFICATE_DAYS);
    expect(findCredential('lab-vault-tls-certificate').lifetimeDays).toBe(LAB_CERTIFICATE_DAYS);
    expect(LAB_CERTIFICATE_DAYS).toBe(180);
    // The issuer's own expiry: a `claude setup-token` token lasts a year.
    expect(findCredential('gh-claude-code-oauth-token').lifetimeDays).toBe(CLAUDE_CODE_OAUTH_TOKEN_DAYS);
    expect(CLAUDE_CODE_OAUTH_TOKEN_DAYS).toBe(365);
    // The Cloudflare admin token: the one-year expiry the owner sets when making it (#1905).
    expect(findCredential('kv-cloudflare-admin-token')).toMatchObject({
      lifetimeDays: CLOUDFLARE_ADMIN_TOKEN_DAYS,
      renewal: 'hand',
      store: 'key-vault',
      issuer: 'Cloudflare account API tokens',
    });
    expect(CLOUDFLARE_ADMIN_TOKEN_DAYS).toBe(365);
    // Muse's Azure secret: the reminder is due at 180 days and the secret
    // itself works 30 more (infra/muse-reader.tf), so the number here is the
    // rotation date, never the 210 days it works for.
    expect(findCredential('tfc-azure-muse-reader-secret').lifetimeDays).toBe(MUSE_READER_ROTATION_DAYS);
    expect(MUSE_READER_ROTATION_DAYS).toBe(180);
    expect(MUSE_READER_GRACE_DAYS).toBe(30);
    expect(findCredential('tfc-azure-muse-reader-secret').rotate).toContain(
      `it stops working ${MUSE_READER_GRACE_DAYS} days after this reminder`
    );
    // Held to the Terraform, so the two numbers cannot drift apart.
    const terraform = readFileSync(new URL('../../../../infra/muse-reader.tf', import.meta.url), 'utf8');
    expect(terraform).toMatch(new RegExp(`muse_reader_secret_days\\s*=\\s*${MUSE_READER_ROTATION_DAYS}\\b`));
    expect(terraform).toMatch(new RegExp(`muse_reader_secret_grace_days\\s*=\\s*${MUSE_READER_GRACE_DAYS}\\b`));
    // The owner's rule for the hand-only ones that never expire (2026-10-09).
    expect(HAND_ROTATION_DAYS).toBe(180);
    for (const id of [
      'kv-anthropic-api-key',
      'kv-telegram-bot-token',
      'kv-firecrawl-api-key',
      'gh-manifest-app-private-key',
      'gh-copilot-review-app-private-key',
      'gh-networkeyes-dockerhub-personal-token',
      'lab-coder-github-oauth-secret',
      'tfc-azure-cloudflare-api-token',
      'tfc-lab-cloudflare-api-token',
      'lab-caddy-cloudflare-api-token',
    ]) {
      expect(findCredential(id).lifetimeDays, id).toBe(HAND_ROTATION_DAYS);
    }
    // The Community Days key does expire (six months after it is made), so
    // its 180 is its own number, not this rule (#1823).
    expect(findCredential('kv-community-days-api-key').lifetimeDays).toBe(180);
  });

  it('registers the NetworkEyes Docker Hub token as a hand-renewed GitHub secret of that repository, with how to replace it', () => {
    const row = findCredential('gh-networkeyes-dockerhub-personal-token');
    expect(row).toMatchObject({
      name: 'DOCKERHUB_PERSONAL_TOKEN',
      store: 'github-actions',
      renewal: 'hand',
      lifetimeDays: HAND_ROTATION_DAYS,
    });
    expect(row.consumer).toContain('370-registry-cleanup.yml');
    expect(row.consumer).toContain('HCW-NetworkEyes_App');
    expect(row.rotate).toContain('--repo saulpatinojr/HCW-NetworkEyes_App');
  });

  it('marks the Coder tokens as renewed by the lab host, with their lifetimes', () => {
    const status = findCredential('kv-coder-status-token');
    expect(status.renewal).toBe('automation');
    expect(status.lifetimeDays).toBe(90);
    expect(status.source).toEqual({ secret: 'CODER-STATUS-TOKEN', coder: 'statusToken' });
    const rotation = findCredential('lab-coder-rotation-credential');
    expect(rotation.renewal).toBe('automation');
    expect(rotation.lifetimeDays).toBe(365);
    expect(rotation.source).toEqual({ coder: 'rotationToken' });
  });

  it('keeps the MCP OAuth connections, renewed by their timer', () => {
    for (const [id, server] of [
      ['mcp-plaud', 'plaud'],
      ['mcp-replicate', 'replicate-mcp'],
      ['mcp-hostinger', 'hostinger-mcp'],
    ]) {
      expect(findCredential(id).renewal).toBe('automation');
      expect(findCredential(id).source).toEqual({ mcpServer: server });
    }
  });

  it('marks the Cloudflare API tokens as renewed by hand, with the roll script as the tool (#1927)', () => {
    // Nothing schedules scripts/roll-cloudflare-tokens.mjs, and a scheduled
    // roll would need a stored secret able to roll tokens, which is the
    // owner's call. So a person runs it, and the reminder says when.
    for (const id of [
      'tfc-azure-cloudflare-api-token',
      'tfc-lab-cloudflare-api-token',
      'lab-caddy-cloudflare-api-token',
    ]) {
      const entry = findCredential(id);
      expect(entry.renewal, id).toBe('hand');
      expect(entry.lifetimeDays, id).toBe(HAND_ROTATION_DAYS);
      expect(entry.rotate, id).toMatch(/scripts\/roll-cloudflare-tokens\.mjs --target (azure|lab|caddy)\b/);
      expect(isRecordable(entry), id).toBe(true);
    }
  });

  it('marks Google API keys and AWS pricing access keys as renewed by automation', () => {
    for (const id of [
      'kv-gemini-api-key',
      'kv-youtube-api-key',
      'kv-gcp-billing-api-key',
      'kv-aws-access-key-id',
      'kv-aws-secret-access-key',
    ]) {
      const entry = findCredential(id);
      expect(entry.renewal, id).toBe('automation');
      expect(entry.lifetimeDays, id).toBeNull();
      expect(entry.rotate, id).toMatch(/roll-cloud-credentials/i);
      expect(isRecordable(entry), id).toBe(false);
    }
  });

  it('calls an identifier an identifier, not a credential to rotate', () => {
    for (const name of ['TELEGRAM-CHAT-ID', 'PUBLER-WORKSPACE-ID', 'PODBEAN-CLIENT-ID', 'CODER-URL']) {
      expect(findCredential(keyVaultCredentialId(name)).renewal).toBe('none');
    }
  });
});

describe('the tool add-ons (lab-host/ansible/group_vars/all.yml)', () => {
  it('has one row for each vault key an add-on is given, and no other', () => {
    const vars = readFileSync(new URL('../../../../lab-host/ansible/group_vars/all.yml', import.meta.url), 'utf8');
    const given = [...vars.matchAll(/^ +[A-Z_]+: (vault_addon_\w+)$/gm)].map(([, name]) => name).sort();
    const listed = CREDENTIAL_REGISTER.filter(({ name }) => name.startsWith('vault_addon_')).map(({ name }) => name).sort();
    expect(given.length).toBeGreaterThan(0);
    expect(listed).toEqual(given);
  });
});

describe('lookups', () => {
  it('finds by id and nothing else', () => {
    expect(findCredential('kv-anthropic-api-key').name).toBe('ANTHROPIC-API-KEY');
    expect(findCredential('constructor')).toBeUndefined();
    expect(findCredential(undefined)).toBeUndefined();
  });

  it('lets only a hand-renewed credential take a recorded rotation', () => {
    expect(isRecordable(findCredential('kv-anthropic-api-key'))).toBe(true);
    expect(isRecordable(findCredential('lab-agent-certificate'))).toBe(true);
    expect(isRecordable(findCredential('kv-coder-status-token'))).toBe(false);
    expect(isRecordable(findCredential('gh-oidc-production'))).toBe(false);
    expect(isRecordable(findCredential('kv-telegram-chat-id'))).toBe(false);
  });

  it('lists every store an entry uses, and no unused one', () => {
    const used = new Set(CREDENTIAL_REGISTER.map((entry) => entry.store));
    expect(CREDENTIAL_STORES.map((store) => store.id).filter((id) => !used.has(id))).toEqual([]);
  });
});
