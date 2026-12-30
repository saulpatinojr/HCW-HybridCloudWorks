import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MIN_SECRET_LENGTH,
  SECRET_STATE_WRITE_ATTEMPTS,
  computeSecretState,
  createAdminSecretHandlers,
  processStartedAt,
  recordSecretVerdict,
  rejectSecretValue,
  updateSecretRecord,
  writeCatalogSecret,
} from './admin-secrets.js';
import { recordKeySaved } from './key-history.js';

const STARTED = Date.parse('2026-08-29T10:00:00.000Z');
const before = (iso) => iso; // readability at call sites

const entry = { setting: 'GEMINI_API_KEY', secret: 'GEMINI-API-KEY' };

/**
 * The state document with real ETag semantics: a replace with a stale
 * `_etag` is a 412 and a create over an existing document a 409, as Cosmos
 * answers them. `upsertDoc` is there only to prove nothing calls it: a blind
 * whole-document write is what lost concurrent writes (review of #1030).
 */
function buildStore(initial = {}) {
  let etag = 0;
  const stamp = (next) => ({ ...next, _etag: `"e${++etag}"` });
  let doc = Object.keys(initial).length ? stamp({ id: 'secret_state', secrets: initial }) : null;
  return {
    readDoc: vi.fn(async () => (doc ? structuredClone(doc) : null)),
    createDoc: vi.fn(async (_c, next) => {
      if (doc) throw Object.assign(new Error('conflict'), { code: 409 });
      doc = stamp(next);
      return doc;
    }),
    replaceDocIfMatch: vi.fn(async (_c, next) => {
      if (!doc || doc._etag !== next._etag) {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      }
      doc = stamp(next);
      return doc;
    }),
    upsertDoc: vi.fn(async () => {
      throw new Error('the state document must not be written blind');
    }),
    current: () => doc,
  };
}

function buildDeps(overrides = {}) {
  const store = overrides.store ?? buildStore();
  return {
    guard: { requireRole: vi.fn(async () => ({ user: { oid: 'admin-1' }, role: 'super_admin', error: null })) },
    store,
    env: { GEMINI_API_KEY: 'live-gemini-value' },
    now: () => '2026-08-29T12:00:00.000Z',
    startedAt: STARTED,
    vault: {
      setVaultSecret: vi.fn(async () => ({ version: 'v2' })),
      refreshKeyVaultReferences: vi.fn(async () => ({ refreshed: true, reason: null })),
    },
    randomSecret: () => 'generated-value-that-is-long-enough',
    log: { error: vi.fn(), warn: vi.fn() },
    ...overrides,
    _store: store,
  };
}

const request = (body) => ({ json: async () => body });

// ---------------------------------------------------------------------------

describe('the value never comes back', () => {
  it('does not appear anywhere in the status response, for any secret', async () => {
    // THE test for this feature. Not "no field called value" — a scan of the
    // whole serialised body, so a field added later that happens to carry the
    // credential fails here rather than in production.
    const secretValues = {
      GEMINI_API_KEY: 'gem-SUPERSECRET-1111111111',
      ANTHROPIC_API_KEY: 'ant-SUPERSECRET-2222222222',
      TELEGRAM_BOT_TOKEN: 'tg-SUPERSECRET-3333333333',
      CLIENT_IP_SALT: 'salt-SUPERSECRET-444444444',
    };
    const deps = buildDeps({ env: secretValues });
    const response = await createAdminSecretHandlers(deps).getSecretStatus(request({}));

    const serialised = JSON.stringify(response.jsonBody);
    for (const value of Object.values(secretValues)) {
      expect(serialised).not.toContain(value);
    }
    expect(serialised).not.toContain('SUPERSECRET');
  });

  it('does not echo the value in the write response', async () => {
    const deps = buildDeps();
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' })
    );
    expect(JSON.stringify(response.jsonBody)).not.toContain('BRANDNEW');
  });

  it('does not put the value in the Cosmos state document', async () => {
    // The state doc is read by anything with Cosmos access. It records WHEN and
    // WHO, never WHAT.
    const deps = buildDeps();
    await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' })
    );
    expect(JSON.stringify(deps._store.current())).not.toContain('BRANDNEW');
  });

  it('records who saved which key for the Change history, without the value, and still answers when that fails', async () => {
    const deps = buildDeps();
    const rows = [];
    const upsertDoc = vi.fn(async (container, row) => rows.push([container, row]));
    deps.recordSaved = recordKeySaved({ upsertDoc });
    const save = (body) => createAdminSecretHandlers(deps).putSecret(request(body));
    await save({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' });
    expect(rows).toEqual([
      ['admin_audit_logs', expect.objectContaining({ action: 'secret_saved', userId: 'admin-1', details: { secret: 'GEMINI-API-KEY', generated: false } })],
    ]);
    expect(JSON.stringify(rows)).not.toContain('BRANDNEW');

    upsertDoc.mockRejectedValue(new Error('down'));
    expect((await save({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' })).status).toBe(200);
    upsertDoc.mockClear();
    deps.vault.setVaultSecret.mockRejectedValue(new Error('HTTP 403'));
    await save({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' });
    expect(upsertDoc).not.toHaveBeenCalled();
  });

  it('is given that recorder by the live route: without it a save would leave no trace and nothing would say so', () => {
    const route = readFileSync(new URL('../functions/admin-secrets-http.js', import.meta.url), 'utf8');
    expect(route).toContain('recordSaved: recordKeySaved({ upsertDoc })');
  });

  it('does not name the value in an error when Key Vault refuses the write', async () => {
    const deps = buildDeps({
      vault: {
        setVaultSecret: vi.fn(async () => {
          throw new Error('Key Vault refused to set GEMINI-API-KEY: HTTP 403');
        }),
        refreshKeyVaultReferences: vi.fn(),
      },
    });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'gem-BRANDNEW-9999999999' })
    );
    expect(response.status).toBe(502);
    expect(JSON.stringify(response.jsonBody)).not.toContain('BRANDNEW');
    expect(String(deps.log.error.mock.calls)).not.toContain('BRANDNEW');
  });
});

describe('the response carries exactly these fields', () => {
  it('never more than the page needs, whatever the state record grows', async () => {
    // Defence in depth for the no-readback promise: if a future writer records
    // something sensitive per-secret, a spread of the record would carry it
    // into the response. Naming the fields is the guard; this is what holds it.
    const store = buildStore({
      'GEMINI-API-KEY': { lastWriteAt: '2026-08-29T09:00:00.000Z', someFutureField: 'LEAKED' },
    });
    const response = await createAdminSecretHandlers(buildDeps({ store })).getSecretStatus(
      request({})
    );
    const gemini = response.jsonBody.secrets.find((s) => s.secret === 'GEMINI-API-KEY');
    expect(Object.keys(gemini).sort()).toEqual([
      'generatable',
      'hasLivenessCheck',
      'help',
      'label',
      'lastFailAt',
      'lastFailDetail',
      'lastFailStatus',
      'lastOkAt',
      'lastWriteAt',
      'lastWriteBy',
      'secret',
      'section',
      'setting',
      'state',
    ]);
    expect(JSON.stringify(response.jsonBody)).not.toContain('LEAKED');
  });
});

describe('who may use it', () => {
  it('refuses anyone below super_admin on read', async () => {
    const error = { status: 403, jsonBody: { error: 'forbidden' } };
    const deps = buildDeps({ guard: { requireRole: vi.fn(async () => ({ error })) } });
    expect(await createAdminSecretHandlers(deps).getSecretStatus(request({}))).toBe(error);
  });

  it('refuses anyone below super_admin on write, before touching the vault', async () => {
    const error = { status: 403, jsonBody: { error: 'forbidden' } };
    const deps = buildDeps({ guard: { requireRole: vi.fn(async () => ({ error })) } });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-perfectly-good-value' })
    );
    expect(response).toBe(error);
    expect(deps.vault.setVaultSecret).not.toHaveBeenCalled();
  });

  it('asks for super_admin specifically, not merely some role', async () => {
    const deps = buildDeps();
    await createAdminSecretHandlers(deps).getSecretStatus(request({}));
    expect(deps.guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'super_admin');
  });
});

describe('the four lights', () => {
  const at = (iso) => Date.parse(iso);

  it('is gray when the reference never resolved', () => {
    const env = { GEMINI_API_KEY: '@Microsoft.KeyVault(SecretUri=https://v/secrets/GEMINI-API-KEY)' };
    expect(computeSecretState(entry, { env, startedAt: STARTED })).toBe('never');
  });

  it('is gray when the setting is absent entirely', () => {
    expect(computeSecretState(entry, { env: {}, startedAt: STARTED })).toBe('never');
  });

  it('is green when it resolved and nothing reported it broken', () => {
    expect(computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, startedAt: STARTED })).toBe(
      'live'
    );
  });

  it('is amber when the write landed after this worker started', () => {
    const record = { lastWriteAt: '2026-08-29T10:30:00.000Z' };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('pending');
  });

  it('is amber for a ROTATION over a live key, not green', () => {
    // The dangerous case: env still holds the OLD credential, which is a real
    // string. Reporting green would show the previous key's health as the new
    // one's, and the operator would believe a rotation had taken effect.
    const record = { lastWriteAt: '2026-08-29T10:30:00.000Z', lastOkAt: before('2026-08-29T09:00:00.000Z') };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'the-old-key' }, record, startedAt: STARTED })
    ).toBe('pending');
  });

  it('is amber for a FIRST seed, where the reference has not resolved yet', () => {
    // The case a fresh paste actually hits: env still holds the literal
    // reference. Reading env before the write timestamp would call this gray —
    // "never inserted" — one second after inserting it, and the operator would
    // reasonably conclude the page did nothing and paste it again.
    const env = { GEMINI_API_KEY: '@Microsoft.KeyVault(SecretUri=https://v/secrets/GEMINI-API-KEY)' };
    const record = { lastWriteAt: '2026-08-29T10:30:00.000Z' };
    expect(computeSecretState(entry, { env, record, startedAt: STARTED })).toBe('pending');
  });

  it('is amber for a first seed even when the setting is absent entirely', () => {
    const record = { lastWriteAt: '2026-08-29T10:30:00.000Z' };
    expect(computeSecretState(entry, { env: {}, record, startedAt: STARTED })).toBe('pending');
  });

  it('is green once the worker started after the write', () => {
    const record = { lastWriteAt: '2026-08-29T09:30:00.000Z' };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('live');
  });

  it('is red when the last verdict was a rejection', () => {
    const record = { lastFailAt: '2026-08-29T09:50:00.000Z', lastFailStatus: 401 };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('failing');
  });

  it('goes back to green when a later call succeeded', () => {
    const record = { lastFailAt: '2026-08-29T09:00:00.000Z', lastOkAt: '2026-08-29T09:40:00.000Z' };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('live');
  });

  it('stays red when the failure is the more recent of the two', () => {
    const record = { lastOkAt: '2026-08-29T09:00:00.000Z', lastFailAt: '2026-08-29T09:40:00.000Z' };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('failing');
  });

  it('never reports red for a secret that never resolved', () => {
    // A stale failure from before the key was removed must not outrank "there
    // is nothing here" — red says "fix this key", gray says "add one".
    const record = { lastFailAt: '2026-08-29T09:50:00.000Z' };
    expect(computeSecretState(entry, { env: {}, record, startedAt: STARTED })).toBe('never');
  });

  it('ignores unparseable timestamps rather than throwing', () => {
    const record = { lastWriteAt: 'not-a-date', lastFailAt: 'also-not' };
    expect(
      computeSecretState(entry, { env: { GEMINI_API_KEY: 'real' }, record, startedAt: STARTED })
    ).toBe('live');
    expect(at('2026-08-29T10:00:00.000Z')).toBe(STARTED);
  });
});

describe('what it refuses to store', () => {
  it('accepts an ordinary credential', () => {
    expect(rejectSecretValue('not-a-real-key-EXAMPLE-VALUE')).toBeNull();
  });

  it('refuses a pasted Key Vault reference', () => {
    expect(
      rejectSecretValue('@Microsoft.KeyVault(SecretUri=https://v/secrets/GEMINI-API-KEY)')
    ).toMatch(/REFERENCE/);
  });

  it('refuses surrounding whitespace instead of silently trimming it', () => {
    // Trimming for the operator would be friendlier and wrong: if their
    // clipboard has a newline, the NEXT thing they paste somewhere else will
    // too, and here we can say so.
    expect(rejectSecretValue('  not-a-real-key-EXAMPLE  ')).toMatch(/whitespace/);
    expect(rejectSecretValue('not-a-real-key-EXAMPLE\n')).toMatch(/whitespace/);
  });

  it('refuses anything too short to be a credential', () => {
    // Not a run of 'x': that trips the placeholder rule instead, which would
    // make this pass for the wrong reason.
    expect(rejectSecretValue('ab3d5f7h9k')).toMatch(/shorter than/);
    expect(rejectSecretValue('ab3d5f7h9k1m')).toBeNull();
    expect('ab3d5f7h9k1m'.length).toBe(MIN_SECRET_LENGTH);
  });

  it('refuses placeholders', () => {
    for (const bad of ['changeme', 'PLACEHOLDER', 'your-key-here', 'xxxxxxxxxxxx', '<paste here>']) {
      expect(rejectSecretValue(bad), bad).toMatch(/placeholder|shorter than/);
    }
  });

  // #484. THESE TESTS NAME THEIR CODE POINTS AS NUMBERS TOO, for the reason
  // the module gives: a test file about invisible characters that contains
  // invisible characters cannot be reviewed, because the interesting byte is
  // the one nobody can see. Every fixture below is built from an escape.
  const KEY = 'not-a-real-key-EXAMPLE';

  it('refuses a zero-width character that trim cannot reach', () => {
    // The heart of the issue. `trim` removes \u00a0 and \ufeff and only at the ends;
    // it does not touch \u200b even there, and never reaches the middle. Such a
    // value stores clean, resolves clean, and is refused upstream forever.
    for (const cp of [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad]) {
      const bad = KEY.slice(0, 6) + String.fromCodePoint(cp) + KEY.slice(6);
      expect(rejectSecretValue(bad), 'U+' + cp.toString(16)).toMatch(/invisible character/);
    }
  });

  it('refuses a text-direction mark', () => {
    for (const cp of [0x200e, 0x200f, 0x202e, 0x2066, 0x2069]) {
      const bad = String.fromCodePoint(cp) + KEY;
      expect(rejectSecretValue(bad), 'U+' + cp.toString(16)).toMatch(/invisible character/);
    }
  });

  it('refuses a control character in the middle, which trim leaves alone', () => {
    // A newline at the END is the trim rule's business and reads better
    // there; this is the one in the middle, which nothing else catches.
    const bad = KEY.slice(0, 6) + String.fromCodePoint(0x0a) + KEY.slice(6);
    expect(rejectSecretValue(bad)).toMatch(/control character/);
  });

  it('refuses a value still wearing its quotes', () => {
    const pairs = [[0x22, 0x22], [0x27, 0x27], [0x60, 0x60], [0x201c, 0x201d], [0x2018, 0x2019]];
    for (const [open, close] of pairs) {
      const bad = String.fromCodePoint(open) + KEY + String.fromCodePoint(close);
      expect(rejectSecretValue(bad), 'U+' + open.toString(16)).toMatch(/wrapped in quotes/);
    }
  });

  it('allows a quote INSIDE a value, which is not the same thing', () => {
    // Only a matched wrapping pair is refused. A credential is allowed to
    // contain a quote, and refusing that would reject real keys.
    expect(rejectSecretValue(KEY.slice(0, 6) + String.fromCodePoint(0x22) + KEY.slice(6))).toBeNull();
  });

  it('refuses a curly quote a keyboard substituted', () => {
    const bad = KEY.slice(0, 6) + String.fromCodePoint(0x2019) + KEY.slice(6);
    expect(rejectSecretValue(bad)).toMatch(/curly quote/);
  });

  it('quotes the label it found rather than complaining about a space', () => {
    // A pasted header line trips three rules at once. The useful sentence is
    // the one about the label, so this check runs before the whitespace one.
    //
    // Asserted on the QUOTED PREFIX, not on the surrounding sentence: the
    // behaviour under test is "it tells you which label it found", and an
    // assertion on the prose would fail the next time the prose is corrected
    // for accuracy - which is exactly what happened to this check.
    for (const label of ['Bearer', 'Basic', 'Token', 'api_key', 'API-KEY']) {
      const sep = label.toLowerCase().includes('key') || label === 'Token' ? ': ' : ' ';
      expect(rejectSecretValue(label + sep + KEY), label).toMatch(new RegExp('"' + label + '"'));
    }
    expect(rejectSecretValue('Authorization: Bearer ' + KEY)).toMatch(/"Authorization:"/);
  });

  it('does not call a config-file label an Authorization header', () => {
    // Half of these prefixes are not auth schemes at all - `api_key:` is a
    // YAML key or a .env line far more often than a header - so the sentence
    // says the label precedes the credential, which is true of all of them.
    // Naming the wrong source on the one check whose purpose is naming the
    // right one is the same defect the whitespace message had.
    expect(rejectSecretValue('api_key: ' + KEY)).not.toMatch(/Authorization header/);
    expect(rejectSecretValue('api_key: ' + KEY)).toMatch(/labels the credential/);
  });

  it('names Bearer-API rather than Bearer, so the message is not subtly wrong', () => {
    // The alternation is ordered longest-first. With `bearer` earlier, a
    // Publer value would match the short one and the sentence would quote a
    // scheme the operator never pasted.
    expect(rejectSecretValue('Bearer-API ' + KEY)).toMatch(/"Bearer-API"/);
  });

  it('leaves a credential that merely begins with those letters alone', () => {
    // The trailing separator is what makes the check safe: without it, a real
    // key starting with "token" would be refused for looking like a label.
    expect(rejectSecretValue('tokenXY-not-a-real-key')).toBeNull();
    expect(rejectSecretValue('bearerish-not-a-real-key')).toBeNull();
  });

  it('refuses interior whitespace once no better sentence applies', () => {
    expect(rejectSecretValue(KEY.slice(0, 6) + ' ' + KEY.slice(6))).toMatch(/whitespace inside/);
  });

  it('catches the Unicode spaces too, which is why the message says whitespace', () => {
    // `\s` is wider than the space bar, and the wide part is precisely what
    // survives to that check: every ASCII whitespace character is a control
    // character and is refused earlier with a better sentence. U+2028 is a
    // line separator, so calling it "a space" would name the wrong thing on
    // the one check whose purpose is naming the right one.
    for (const cp of [0x0020, 0x00a0, 0x2003, 0x2028, 0x3000]) {
      const bad = KEY.slice(0, 6) + String.fromCodePoint(cp) + KEY.slice(6);
      expect(rejectSecretValue(bad), 'U+' + cp.toString(16)).toMatch(/whitespace inside/);
    }
  });

  it('refuses an ASCII tab as a control character, not as whitespace', () => {
    // The ordering that makes the sentence above true: a tab is U+0009 and
    // never reaches the whitespace check.
    const bad = KEY.slice(0, 6) + String.fromCodePoint(0x09) + KEY.slice(6);
    expect(rejectSecretValue(bad)).toMatch(/control character/);
  });

  it('still calls a placeholder a placeholder', () => {
    // The new checks run last for exactly this reason: '<paste here>' has a
    // space in it, and reporting that would bury the real problem.
    expect(rejectSecretValue('<paste here>')).toMatch(/placeholder/);
  });

  it('leaves credentials that are actually fine alone', () => {
    // The regression guard: the punctuation real credentials use - hyphens,
    // underscores, dots, colons and mixed case - all survive.
    //
    // NOT written in any real provider's key shape, deliberately. The first
    // draft used `sk-ant-api03-`, `AIzaSy` and `xoxb-` prefixes, which a
    // secret scanner cannot tell from live values; #485 made the same
    // correction for the same reason, and the false positive costs a real
    // rotation. The three pre-existing fixtures above were changed with them.
    for (const ok of [
      'not-a-real-key-with-hyphens',
      'not_a_real_key.with.dots_0189',
      'not-a-real-key:with-a-colon',
      'NotARealKeyWithMixedCase99',
    ]) {
      expect(rejectSecretValue(ok), ok).toBeNull();
    }
  });
  it('refuses an empty or non-string value', () => {
    for (const bad of ['', null, undefined, 42, {}]) {
      expect(rejectSecretValue(bad)).toMatch(/no value/);
    }
  });
});

describe('after a recorded write, the credential reminders follow (review of #1039)', () => {
  it('runs the follow-up once after the write is recorded, and answers as before', async () => {
    const afterSecretWrite = vi.fn(async () => ({ synced: true }));
    const deps = buildDeps({ afterSecretWrite });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.status).toBe(200);
    expect(afterSecretWrite).toHaveBeenCalledTimes(1);
    // After the record, so the sync it starts reads the new lastWriteAt.
    expect(deps._store.current().secrets['GEMINI-API-KEY'].lastWriteAt).toBe('2026-08-29T12:00:00.000Z');
  });

  it('keeps the 200 when the follow-up fails, and logs it without the secret name', async () => {
    const afterSecretWrite = vi.fn(async () => {
      throw Object.assign(new Error('read of dbs/hcw/colls/admin_config/docs/reminders failed'), { code: 503 });
    });
    const deps = buildDeps({ afterSecretWrite });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.status).toBe(200);
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    const line = deps.log.warn.mock.calls[0][0];
    expect(line).not.toContain('GEMINI');
    // A stable code, never the error's message, which can carry request
    // details such as a document path (review of #1039).
    expect(line).toContain('(503)');
    expect(line).not.toContain('dbs/hcw');
  });

  it('does not run when Key Vault refused the write', async () => {
    const afterSecretWrite = vi.fn();
    const deps = buildDeps({
      afterSecretWrite,
      vault: {
        setVaultSecret: vi.fn(async () => {
          throw new Error('HTTP 403');
        }),
        refreshKeyVaultReferences: vi.fn(),
      },
    });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.status).not.toBe(200);
    expect(afterSecretWrite).not.toHaveBeenCalled();
  });
});

describe('writing', () => {
  let handlers;
  let deps;
  beforeEach(() => {
    deps = buildDeps();
    handlers = createAdminSecretHandlers(deps);
  });

  it('writes the pasted value under the catalogue name', async () => {
    await handlers.putSecret(request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' }));
    expect(deps.vault.setVaultSecret).toHaveBeenCalledWith(
      'GEMINI-API-KEY',
      'a-good-long-value',
      expect.anything()
    );
  });

  it('refuses a name the estate does not declare, without touching the vault', async () => {
    const response = await handlers.putSecret(
      request({ secret: 'SOME-OTHER-SECRET', value: 'a-good-long-value' })
    );
    expect(response.status).toBe(400);
    expect(deps.vault.setVaultSecret).not.toHaveBeenCalled();
  });

  it('records who wrote it and when, and clears any previous verdict', async () => {
    // A rotation makes the old key's 401 meaningless. Carrying it forward
    // would show the new key red before anything had tried it.
    const store = buildStore({
      'GEMINI-API-KEY': {
        lastFailAt: '2026-08-29T09:00:00.000Z',
        lastFailStatus: 401,
        lastOkAt: '2026-08-29T08:00:00.000Z',
      },
    });
    deps = buildDeps({ store });
    await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    const record = store.current().secrets['GEMINI-API-KEY'];
    expect(record.lastWriteAt).toBe('2026-08-29T12:00:00.000Z');
    expect(record.lastWriteBy).toBe('admin-1');
    expect(record.lastFailAt).toBeNull();
    expect(record.lastFailStatus).toBeNull();
    // Also the stale SUCCESS. It changes no light, but the page prints it as
    // "last verified", and a freshly rotated key has never been verified.
    expect(record.lastOkAt).toBeNull();
  });

  it('reports the new secret as pending, not live', async () => {
    const response = await handlers.putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.jsonBody.secret.state).toBe('pending');
  });

  it('does not record a write that Key Vault refused', async () => {
    const store = buildStore();
    deps = buildDeps({
      store,
      vault: {
        setVaultSecret: vi.fn(async () => {
          throw new Error('HTTP 403');
        }),
        refreshKeyVaultReferences: vi.fn(),
      },
    });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.status).toBe(502);
    expect(store.current()).toBeNull();
  });

  it('still succeeds when the refresh call fails — the secret is already stored', async () => {
    // The failure mode this prevents: reporting "seeding failed" for a seeding
    // that worked, whereupon the operator pastes the key again.
    deps = buildDeps({
      vault: {
        setVaultSecret: vi.fn(async () => ({ version: 'v2' })),
        refreshKeyVaultReferences: vi.fn(async () => ({ refreshed: false, reason: 'HTTP 403' })),
      },
    });
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
    );
    expect(response.status).toBe(200);
    expect(response.jsonBody.refreshed).toBe(false);
    expect(response.jsonBody.message).toMatch(/within 24 hours/);
  });
});

describe('generating', () => {
  it('generates for a value this estate invents', async () => {
    const deps = buildDeps();
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'PREVIEW-SIGNING-SECRET', generate: true })
    );
    expect(response.status).toBe(200);
    expect(deps.vault.setVaultSecret).toHaveBeenCalledWith(
      'PREVIEW-SIGNING-SECRET',
      'generated-value-that-is-long-enough',
      expect.anything()
    );
  });

  it('refuses to generate a credential an upstream service issues', async () => {
    // A generated Gemini key is not weak, it is WRONG — and it would show a
    // green light while every call 401s.
    const deps = buildDeps();
    const response = await createAdminSecretHandlers(deps).putSecret(
      request({ secret: 'GEMINI-API-KEY', generate: true })
    );
    expect(response.status).toBe(400);
    expect(response.jsonBody.error).toMatch(/upstream service/);
    expect(deps.vault.setVaultSecret).not.toHaveBeenCalled();
  });
});

describe('recording verdicts', () => {
  it('records a rejection so the light turns red', async () => {
    const store = buildStore();
    await recordSecretVerdict(store, 'GEMINI-API-KEY', {
      ok: false,
      status: 401,
      now: () => '2026-08-29T12:00:00.000Z',
    });
    expect(store.current().secrets['GEMINI-API-KEY']).toMatchObject({
      lastFailAt: '2026-08-29T12:00:00.000Z',
      lastFailStatus: 401,
    });
  });

  it('records a success so the light goes back to green', async () => {
    const store = buildStore({ 'GEMINI-API-KEY': { lastFailAt: '2026-08-29T09:00:00.000Z' } });
    await recordSecretVerdict(store, 'GEMINI-API-KEY', {
      ok: true,
      now: () => '2026-08-29T12:00:00.000Z',
    });
    const record = store.current().secrets['GEMINI-API-KEY'];
    expect(record.lastOkAt).toBe('2026-08-29T12:00:00.000Z');
    // The failure is KEPT, not erased — the state machine compares the two, and
    // erasing history would hide a key that is flapping.
    expect(record.lastFailAt).toBe('2026-08-29T09:00:00.000Z');
  });

  it('ignores a name outside the catalogue rather than growing the document', async () => {
    const store = buildStore();
    await recordSecretVerdict(store, 'NOT-A-SECRET', { ok: false, status: 401 });
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('does nothing without a store', async () => {
    await expect(recordSecretVerdict(null, 'GEMINI-API-KEY', { ok: true })).resolves.toBeUndefined();
  });
});

describe('processStartedAt', () => {
  it('derives the start from uptime, not from module load', () => {
    expect(processStartedAt(10_000, 4)).toBe(6_000);
  });
});

describe('writeCatalogSecret, the one writer behind the Keys tab and the lab agent', () => {
  // The lab agent's Coder status token renewal (labs/coder-automation.js)
  // calls this directly, so its refusals are pinned here, not only through
  // putSecret.
  // Built at run time: a literal in Coder's API key shape reads as a leaked
  // token to secret scanners (GitGuardian flagged these on #1030).
  const VALUE = ['FAKEKEYID0', 'FAKESECRETFAKESECRET00'].join('-');
  const noSleep = { sleep: async () => {} };
  const write = (deps, over = {}, stateOptions = noSleep) =>
    writeCatalogSecret(
      { store: deps._store, env: deps.env, now: deps.now, vault: deps.vault, log: deps.log },
      { name: 'CODER-STATUS-TOKEN', value: VALUE, actor: 'lab-agent:vps-1', ...over },
      stateOptions
    );

  it('refuses a name outside the catalogue and a value rejectSecretValue refuses, before the vault', async () => {
    const deps = buildDeps();
    expect(await write(deps, { name: 'NOT-A-SECRET' })).toEqual({
      ok: false,
      vaultWritten: false,
      status: 400,
      error: 'NOT-A-SECRET is not a secret this estate declares',
    });
    expect(await write(deps, { value: ' padded-value-long-enough' })).toMatchObject({
      ok: false,
      vaultWritten: false,
      status: 400,
    });
    expect(deps.vault.setVaultSecret).not.toHaveBeenCalled();
    expect(deps._store.current()).toBeNull();
  });

  it('writes, refreshes and records the actor it is given, and never the value', async () => {
    const deps = buildDeps();
    const written = await write(deps);
    expect(written).toMatchObject({ ok: true, vaultWritten: true, recorded: true, refresh: { refreshed: true } });
    expect(written.entry.setting).toBe('CODER_STATUS_TOKEN');
    expect(written.record).toMatchObject({ lastWriteBy: 'lab-agent:vps-1', lastWriteVersion: 'v2' });
    expect(JSON.stringify(deps._store.current())).not.toContain('FAKESECRET');
    expect(JSON.stringify(written)).not.toContain('FAKESECRET');
  });

  it('answers 502 and records nothing when Key Vault refuses', async () => {
    const deps = buildDeps({
      vault: {
        setVaultSecret: vi.fn(async () => {
          throw new Error('Key Vault refused to set CODER-STATUS-TOKEN: HTTP 403');
        }),
        refreshKeyVaultReferences: vi.fn(),
      },
    });
    expect(await write(deps)).toMatchObject({ ok: false, vaultWritten: false, status: 502 });
    expect(deps.vault.refreshKeyVaultReferences).not.toHaveBeenCalled();
    expect(deps._store.current()).toBeNull();
  });

  describe('once the vault has the value, it never throws and never says it was not stored', () => {
    it('reports vaultWritten when the state record cannot be written', async () => {
      const deps = buildDeps();
      deps._store.createDoc = vi.fn(async () => {
        throw Object.assign(new Error('service unavailable'), { code: 503 });
      });
      const written = await write(deps);
      expect(written).toMatchObject({
        ok: false,
        vaultWritten: true,
        recorded: false,
        status: 500,
        error: 'the Keys tab could not record the write (503), so its light may lag',
      });
      expect(deps.vault.setVaultSecret).toHaveBeenCalledTimes(1);
      // The record it meant to write, so a caller can still show it as pending.
      expect(written.record).toMatchObject({ lastWriteBy: 'lab-agent:vps-1' });
    });

    it('reports vaultWritten when the state document never stops changing', async () => {
      const deps = buildDeps({ store: buildStore({ 'GEMINI-API-KEY': {} }) });
      deps._store.replaceDocIfMatch = vi.fn(async () => {
        throw Object.assign(new Error('precondition failed'), { code: 412 });
      });
      const written = await write(deps);
      expect(written).toMatchObject({ ok: false, vaultWritten: true, error: expect.stringMatching(/CONFLICT/) });
      expect(deps._store.replaceDocIfMatch).toHaveBeenCalledTimes(SECRET_STATE_WRITE_ATTEMPTS);
    });

    it('counts a refresh that throws as not refreshed, and still records the write', async () => {
      const deps = buildDeps({
        vault: {
          setVaultSecret: vi.fn(async () => ({ version: 'v3' })),
          refreshKeyVaultReferences: vi.fn(async () => {
            throw new Error('ARM throttled');
          }),
        },
      });
      const written = await write(deps);
      expect(written).toMatchObject({ ok: true, vaultWritten: true, refresh: { refreshed: false } });
      expect(deps._store.current().secrets['CODER-STATUS-TOKEN'].lastWriteVersion).toBe('v3');
    });

    it('the Keys tab says Stored, but, rather than reporting a failed write', async () => {
      const deps = buildDeps();
      deps._store.createDoc = vi.fn(async () => {
        throw Object.assign(new Error('service unavailable'), { code: 503 });
      });
      const response = await createAdminSecretHandlers(deps).putSecret(
        request({ secret: 'GEMINI-API-KEY', value: 'a-good-long-value' })
      );
      expect(response.status).toBe(200);
      expect(response.jsonBody.success).toBe(true);
      expect(response.jsonBody.message).toMatch(/^Stored, but the Keys tab could not record the write \(503\)/);
      expect(response.jsonBody.secret.state).toBe('pending');
    });
  });
});

describe('the state document: one secret’s record at a time, under its ETag (review of #1030)', () => {
  const noSleep = { sleep: async () => {} };

  it('keeps a verdict that lands between a write’s read and its replace, which a blind upsert discarded', async () => {
    // Before: the writer read { GEMINI: failed }, the verdict wrote
    // { GEMINI: ok }, and the writer's whole-map upsert put { GEMINI: failed }
    // back with its own entry beside it. The verdict was lost, and the Keys
    // row showed a key as rejected that had just worked.
    const store = buildStore({ 'GEMINI-API-KEY': { lastFailAt: '2026-10-08T09:00:00.000Z' } });
    const replace = store.replaceDocIfMatch;
    let raced = false;
    store.replaceDocIfMatch = vi.fn(async (container, next, options) => {
      if (!raced) {
        raced = true;
        await recordSecretVerdict(
          { ...store, replaceDocIfMatch: replace },
          'GEMINI-API-KEY',
          { ok: true, now: () => '2026-10-08T10:00:00.000Z' },
          noSleep
        );
      }
      return replace(container, next, options);
    });

    const written = await writeCatalogSecret(
      {
        store,
        env: {},
        now: () => '2026-10-08T10:00:01.000Z',
        vault: {
          setVaultSecret: vi.fn(async () => ({ version: 'v9' })),
          refreshKeyVaultReferences: vi.fn(async () => ({ refreshed: true, reason: null })),
        },
        log: { error: vi.fn() },
      },
      { name: 'CODER-STATUS-TOKEN', value: 'a-good-long-value', actor: 'lab-agent:vps-1' },
      noSleep
    );

    expect(written.recorded).toBe(true);
    // The writer lost the first race, read again, and wrote on top of the verdict.
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(2);
    const { secrets } = store.current();
    expect(secrets['GEMINI-API-KEY'].lastOkAt).toBe('2026-10-08T10:00:00.000Z');
    expect(secrets['GEMINI-API-KEY'].lastFailAt).toBe('2026-10-08T09:00:00.000Z');
    expect(secrets['CODER-STATUS-TOKEN'].lastWriteBy).toBe('lab-agent:vps-1');
  });

  it('reads again when two first writes race to create the document', async () => {
    const store = buildStore();
    const create = store.createDoc;
    let raced = false;
    store.createDoc = vi.fn(async (container, next) => {
      if (!raced) {
        raced = true;
        await create(container, { id: 'secret_state', secrets: { 'GEMINI-API-KEY': { lastOkAt: 'x' } } });
      }
      return create(container, next);
    });
    await recordSecretVerdict(store, 'OPENAI-API-KEY', { ok: false, status: 401, now: () => 't' }, noSleep);
    const { secrets } = store.current();
    expect(secrets['GEMINI-API-KEY'].lastOkAt).toBe('x');
    expect(secrets['OPENAI-API-KEY'].lastFailStatus).toBe(401);
  });

  it('changes only the named record, and gives up with CONFLICT after its attempts', async () => {
    const store = buildStore({ 'GEMINI-API-KEY': { lastOkAt: 'g' }, 'OPENAI-API-KEY': { lastOkAt: 'o' } });
    const record = await updateSecretRecord(store, 'GEMINI-API-KEY', (r) => ({ ...r, lastFailAt: 'f' }), noSleep);
    expect(record).toEqual({ lastOkAt: 'g', lastFailAt: 'f' });
    expect(store.current().secrets['OPENAI-API-KEY']).toEqual({ lastOkAt: 'o' });

    store.replaceDocIfMatch = vi.fn(async () => {
      throw Object.assign(new Error('precondition failed'), { code: 412 });
    });
    await expect(updateSecretRecord(store, 'GEMINI-API-KEY', (r) => r, noSleep)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'The secret state kept changing while it was written',
    });
  });

  it('does not retry an error that is not a lost race', async () => {
    const store = buildStore({ 'GEMINI-API-KEY': {} });
    store.replaceDocIfMatch = vi.fn(async () => {
      throw Object.assign(new Error('forbidden'), { code: 403 });
    });
    await expect(updateSecretRecord(store, 'GEMINI-API-KEY', (r) => r, noSleep)).rejects.toMatchObject({ code: 403 });
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(1);
  });
});
