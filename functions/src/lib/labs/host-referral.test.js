/**
 * The owner's host referral link (owner decision 2026-12-05): stored in
 * admin_config/labs_public through the platform-settings routes, and read by
 * the anonymous GET public/labs/host-referral. The load-bearing assertions:
 * the setting refuses anything but an empty value or a plain https link, a
 * save is conditional like every other setting, the audit row never carries
 * the link, and the public answer is exactly one field that a failure can
 * only empty, never fill.
 */
import { describe, it, expect, vi } from 'vitest';

import {
  DEFAULT_HOST_REFERRAL,
  HOST_REFERRAL_CACHE_SECONDS,
  createHostReferralHandler,
} from './host-referral.js';
import {
  LABS_PUBLIC_CONFIG_ID,
  emptyLabsPublic,
  isAcceptableReferralUrl,
  normalizeLabsPublic,
} from './public-settings.js';
import {
  PlatformSettingValidationError,
  createPlatformSettingsHandlers,
  presentSetting,
  resolveSetting,
} from '../platform-settings.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

const LINK = 'https://example.com/referral?REFERRALCODE=EXAMPLE1';

describe('the labs-public setting', () => {
  it('is registered against admin_config/labs_public with an empty default', () => {
    const spec = resolveSetting('labs-public');
    expect(spec.docId).toBe(LABS_PUBLIC_CONFIG_ID);
    expect(LABS_PUBLIC_CONFIG_ID).toBe('labs_public');
    expect(spec.empty()).toEqual({ hostReferralUrl: '' });
    expect(emptyLabsPublic()).toEqual({ hostReferralUrl: '' });
  });

  it('keeps an https link, query string included, and trims it', () => {
    expect(normalizeLabsPublic({ hostReferralUrl: `  ${LINK} ` })).toEqual({
      hostReferralUrl: LINK,
    });
  });

  it('takes an empty or missing link as "hide the line"', () => {
    expect(normalizeLabsPublic({ hostReferralUrl: '' })).toEqual({ hostReferralUrl: '' });
    expect(normalizeLabsPublic({ hostReferralUrl: '   ' })).toEqual({ hostReferralUrl: '' });
    expect(normalizeLabsPublic({})).toEqual({ hostReferralUrl: '' });
  });

  it.each([
    ['http', 'http://example.com/r'],
    ['javascript', 'javascript:alert(1)'],
    ['a path', '/r'],
    ['protocol-relative', '//example.com/r'],
    ['no host', 'https://'],
    ['credentials', 'https://user:pass@example.com/r'],
    ['a user name', 'https://user@example.com/r'],
    ['a space', 'https://example.com/a b'],
    ['a quote', 'https://example.com/a"b'],
    ['an angle bracket', 'https://example.com/<b>'],
    ['too long', `https://example.com/${'a'.repeat(2048)}`],
    ['a control character', 'https://example.com/a\u0001b'],
    ['a zero-width space', 'https://example.com/a\u200Bb'],
    ['a direction override', 'https://example.com/a\u202Eb'],
    ['a soft hyphen', 'https://example.com/a\u00ADb'],
    ['a word joiner', 'https://example.com/a\u2060b'],
  ])('refuses %s', (_label, value) => {
    expect(isAcceptableReferralUrl(value)).toBe(false);
    expect(() => normalizeLabsPublic({ hostReferralUrl: value })).toThrow(
      PlatformSettingValidationError
    );
  });

  it('refuses a value that is not text, and any other field', () => {
    expect(() => normalizeLabsPublic({ hostReferralUrl: 5 })).toThrow(/must be text/);
    expect(() => normalizeLabsPublic({ hostReferralUrl: '', email: 'a@example.com' })).toThrow(
      /Unknown field/
    );
    expect(() => normalizeLabsPublic([])).toThrow(PlatformSettingValidationError);
  });

  it('presents a stored document by its one field and repairs an invalid one to empty', () => {
    const doc = { id: 'labs_public', configScope: ADMIN_CONFIG_PARTITION, hostReferralUrl: LINK };
    expect(presentSetting('labs-public', doc)).toMatchObject({
      value: { hostReferralUrl: LINK },
      stored: 'valid',
    });
    expect(
      presentSetting('labs-public', { ...doc, hostReferralUrl: 'http://example.com' })
    ).toMatchObject({ value: { hostReferralUrl: '' }, stored: 'invalid' });
  });
});

describe('saving the labs-public setting', () => {
  const allowGuard = {
    requireRole: vi.fn(async () => ({ user: { oid: 'u1' }, role: 'editor', error: null })),
  };
  const fixed = { now: () => new Date('2026-12-05T12:00:00.000Z'), uuid: () => 'fixed-uuid' };
  const request = (body, ifMatch) => ({
    params: { setting: 'labs-public' },
    headers: new Headers(ifMatch ? { 'If-Match': ifMatch } : {}),
    json: async () => body,
  });

  it('asks for the editor role, as the Labs page does', async () => {
    const guard = { requireRole: vi.fn(async () => ({ error: { status: 403, body: '{}' } })) };
    const store = {
      readDoc: vi.fn(),
      upsertDoc: vi.fn(),
      createDoc: vi.fn(),
      replaceDocIfMatch: vi.fn(),
    };
    const h = createPlatformSettingsHandlers({ guard, store, ...fixed });
    const res = await h.putSetting(request({ hostReferralUrl: LINK }), {});
    expect(res.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it('creates the document on a first save and audits only whether a link is set', async () => {
    const store = {
      readDoc: vi.fn(async () => null),
      upsertDoc: vi.fn(async (_c, d) => d),
      createDoc: vi.fn(async (_c, d) => ({ ...d, _etag: '"e1"' })),
      replaceDocIfMatch: vi.fn(),
    };
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.putSetting(request({ hostReferralUrl: LINK }), {});
    expect(res.status).toBe(200);
    expect(store.createDoc).toHaveBeenCalledWith('admin_config', {
      id: 'labs_public',
      configScope: ADMIN_CONFIG_PARTITION,
      hostReferralUrl: LINK,
      updatedAt: '2026-12-05T12:00:00.000Z',
      updatedBy: 'u1',
    });
    const audit = store.upsertDoc.mock.calls.find(([c]) => c === 'admin_audit_logs')[1];
    expect(audit.details).toEqual({ setting: 'labs-public', hostReferralUrl: true });
    expect(JSON.stringify(audit)).not.toContain('example.com');
  });

  it('replaces a stored document only under the version the page read (412 otherwise)', async () => {
    const stored = { id: 'labs_public', hostReferralUrl: LINK, _etag: '"current"' };
    const store = {
      readDoc: vi.fn(async () => stored),
      upsertDoc: vi.fn(async (_c, d) => d),
      createDoc: vi.fn(),
      replaceDocIfMatch: vi.fn(async (_c, d) => ({ ...d, _etag: '"next"' })),
    };
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const stale = await h.putSetting(request({ hostReferralUrl: '' }, '"older"'), {});
    expect(stale.status).toBe(412);
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    const ok = await h.putSetting(request({ hostReferralUrl: '' }, '"current"'), {});
    expect(ok.status).toBe(200);
    expect(store.replaceDocIfMatch).toHaveBeenCalledTimes(1);
  });

  it('answers 400 for a link that is not https and writes nothing', async () => {
    const store = {
      readDoc: vi.fn(async () => null),
      upsertDoc: vi.fn(),
      createDoc: vi.fn(),
      replaceDocIfMatch: vi.fn(),
    };
    const h = createPlatformSettingsHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.putSetting(request({ hostReferralUrl: 'http://example.com' }), {});
    expect(res.status).toBe(400);
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe('GET public/labs/host-referral', () => {
  const makeContext = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
  async function call(readDoc) {
    const store = { readDoc: vi.fn(readDoc) };
    const context = makeContext();
    const res = await createHostReferralHandler({ store })({ method: 'GET' }, context);
    return { res, body: JSON.parse(res.body), store, context };
  }

  it('answers only hostReferralUrl from the stored settings', async () => {
    const { res, body, store } = await call(async () => ({
      id: 'labs_public',
      configScope: ADMIN_CONFIG_PARTITION,
      hostReferralUrl: LINK,
      updatedBy: 'owner-oid',
      _etag: '"abc"',
    }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ hostReferralUrl: LINK });
    expect(store.readDoc).toHaveBeenCalledWith(
      'admin_config',
      'labs_public',
      ADMIN_CONFIG_PARTITION
    );
    for (const leak of ['owner-oid', 'updatedBy', '_etag', 'configScope']) {
      expect(res.body.includes(leak), leak).toBe(false);
    }
  });

  it('is cacheable for five minutes', async () => {
    const { res } = await call(async () => null);
    expect(HOST_REFERRAL_CACHE_SECONDS).toBe(300);
    expect(res.headers).toMatchObject({
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
    });
  });

  it('asks for no identity: a request with no headers and no context is answered', async () => {
    const store = { readDoc: vi.fn(async () => null) };
    const res = await createHostReferralHandler({ store })({}, undefined);
    expect(res.status).toBe(200);
  });

  it('answers an empty link when nothing is saved yet, without a warning', async () => {
    const { body, context } = await call(async () => null);
    expect(body).toEqual({ ...DEFAULT_HOST_REFERRAL });
    expect(body.hostReferralUrl).toBe('');
    expect(context.warn).not.toHaveBeenCalled();
  });

  it('answers an empty link with 200, and logs why without the error text, when the read fails', async () => {
    const { res, body, context } = await call(async () => {
      throw new Error('Cosmos unavailable at secret-host');
    });
    expect(res.status).toBe(200);
    expect(body).toEqual({ hostReferralUrl: '' });
    expect(context.warn).toHaveBeenCalledWith(expect.stringMatching(/settings read failed/));
    expect(context.warn.mock.calls.flat().join(' ')).not.toContain('secret-host');
  });

  it('answers an empty link, and logs the problem without the stored value, for a document that does not validate', async () => {
    const { body, context } = await call(async () => ({
      id: 'labs_public',
      hostReferralUrl: 'javascript:alert(1)',
    }));
    expect(body).toEqual({ hostReferralUrl: '' });
    expect(context.warn).toHaveBeenCalledTimes(1);
    expect(context.warn.mock.calls[0][0]).not.toContain('javascript');
  });
});
