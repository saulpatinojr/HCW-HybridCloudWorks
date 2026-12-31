/**
 * The Keys tab's facts about each key, held to the server's own lists: every
 * catalogue key gets a type, vendor and connection, and the Agent Vault's
 * three references say what the credential register says.
 */
import { describe, expect, it } from 'vitest';
import {
  SECRET_CATALOG,
  SECRET_SECTIONS,
} from '../../../../../functions/src/lib/secret-catalog.js';
import { CREDENTIAL_REGISTER } from '../../../../../functions/src/lib/credentials/register.js';
import { AGENT_VAULT_REFERENCES } from './agentVaultReferences';
import { buildKeyRows, lastValidation, typeOf } from './keysModel';

const rows = buildKeyRows({
  sections: SECRET_SECTIONS,
  secrets: SECRET_CATALOG.map((entry) => ({ ...entry, state: 'live' })),
}).flatMap((group) => group.items);

describe('every key the server declares', () => {
  it('is on the page once, with a type and a vendor', () => {
    expect(rows).toHaveLength(SECRET_CATALOG.length + AGENT_VAULT_REFERENCES.length);
    expect(rows.filter((row) => row.type === 'Other').map((row) => row.secret)).toEqual([]);
    expect(rows.filter((row) => !row.vendor || row.vendor === 'This site')).toEqual([]);
  });

  it('says how it connects, unless it belongs to no service', () => {
    const silent = rows.filter((row) => !row.endpoint).map((row) => row.secret);
    expect(silent.sort()).toEqual(['CLIENT-IP-SALT', 'PREVIEW-SIGNING-SECRET']);
  });

  it('is sorted into the kind of value it is', () => {
    expect(typeOf('AWS-ACCESS-KEY-ID')).toBe('ID');
    expect(typeOf('AWS-SECRET-ACCESS-KEY')).toBe('Secret');
    expect(typeOf('CODER-URL')).toBe('Address');
    expect(typeOf('BEE-API-TOKEN')).toBe('Token');
    expect(typeOf('TURNSTILE-SECRET-KEY')).toBe('Secret');
    expect(typeOf('RESEND-API-KEY')).toBe('API key');
  });
});

describe('the Agent Vault references', () => {
  it('are the four keys the register keeps on the lab host, with its own replace line', () => {
    expect(AGENT_VAULT_REFERENCES.map((item) => item.label)).toEqual([
      'Agent Vault Meta Koda Key',
      'Agent Vault Claude Duet Key',
      'Agent Vault Token',
      'Agent Vault Gemini Key',
    ]);
    for (const item of AGENT_VAULT_REFERENCES) {
      const row = CREDENTIAL_REGISTER.find((entry) => entry.id === item.registerId);
      expect(row).toMatchObject({ name: item.secret, store: 'lab-vault' });
      expect(row.rotate).toContain(item.replaceLine);
    }
  });

  it('are not copied into the site’s own catalogue', () => {
    const names = SECRET_CATALOG.map((entry) => entry.secret.toLowerCase().replaceAll('-', '_'));
    for (const item of AGENT_VAULT_REFERENCES) {
      expect(names).not.toContain(item.secret.replace('vault_', ''));
    }
  });
});

describe('the last check', () => {
  it('is the newest of what the site and the service test saw', () => {
    const row = { lastOkAt: '2026-12-01T00:00:00Z', lastFailAt: null, testedByIds: ['gemini'] };
    expect(lastValidation(row, {})).toMatchObject({ ok: true, by: 'the site' });
    const later = { gemini: { lastFailAt: '2026-12-02T00:00:00Z', lastError: 'no' } };
    expect(lastValidation(row, later)).toMatchObject({ ok: false, by: 'the Google Gemini test' });
    expect(lastValidation({ testedByIds: [] }, {})).toBeNull();
  });
});
