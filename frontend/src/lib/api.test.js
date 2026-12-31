/**
 * authedFetch's `token` option: a caller that has already acquired a bearer
 * token can hand it over and no acquisition happens. Added for the Admin
 * Diagnostics page, which must decode and send the same acquisition; the
 * default path — acquire here, from the cache, with a forced refresh only
 * for a caller that asks (`freshToken`, AP-F12 #936) — is pinned alongside
 * so neither option can quietly become the default.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const acquireApiToken = vi.fn();
vi.mock('@/lib/entraAuth', () => ({ acquireApiToken: (...args) => acquireApiToken(...args) }));
vi.mock('@/lib/functionsBase', () => ({
  requireFunctionsBase: () => 'https://api.example.test/api',
  getFunctionsBase: () => 'https://api.example.test/api',
}));

const okResponse = () => ({ ok: true, status: 200, json: async () => ({}) });

beforeEach(() => {
  acquireApiToken.mockReset().mockResolvedValue('acquired-here');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => okResponse())
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('authedFetch', () => {
  it('sends a pre-acquired token as-is and does not acquire another', async () => {
    const { authedFetch } = await import('@/lib/api');
    await authedFetch('getCurrentAdminStatus', { method: 'GET', token: 'pre-acquired' });

    expect(acquireApiToken).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe('https://api.example.test/api/getCurrentAdminStatus');
    expect(init.headers.Authorization).toBe('Bearer pre-acquired');
    // The option is consumed, not forwarded to fetch as a stray field.
    expect('token' in init).toBe(false);
  });

  it('acquires from the cache when no token is given, and forces a refresh only when asked', async () => {
    const { authedFetch } = await import('@/lib/api');

    // No route forces a refresh on its own any more: getCurrentAdminStatus
    // used to, once per mounted hook instance (AP-F12, #936).
    await authedFetch('getCurrentAdminStatus', { method: 'GET' });
    expect(acquireApiToken).toHaveBeenLastCalledWith({ forceRefresh: false });

    await authedFetch('getLabsSnapshot', { method: 'POST', body: '{}' });
    expect(acquireApiToken).toHaveBeenLastCalledWith({ forceRefresh: false });

    await authedFetch('getCurrentAdminStatus', { method: 'GET', freshToken: true });
    expect(acquireApiToken).toHaveBeenLastCalledWith({ forceRefresh: true });

    expect(acquireApiToken).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer acquired-here');
    // The option is consumed, not forwarded to fetch as a stray field.
    expect('freshToken' in fetch.mock.calls[2][1]).toBe(false);
  });

  it('never lets a caller header replace the Authorization it sends', async () => {
    const { authedFetch } = await import('@/lib/api');
    await authedFetch('getLabsSnapshot', {
      method: 'POST',
      body: '{}',
      headers: {
        Authorization: 'Bearer forged',
        authorization: 'Bearer forged-too',
        'X-Trace': 't1',
      },
    });
    const [[, init]] = fetch.mock.calls;
    // The acquired token wins, exactly once, under the canonical name.
    expect(init.headers.Authorization).toBe('Bearer acquired-here');
    expect(Object.keys(init.headers).filter((h) => h.toLowerCase() === 'authorization')).toEqual([
      'Authorization',
    ]);
    // Other caller headers still get through.
    expect(init.headers['X-Trace']).toBe('t1');
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('the same holds with a pre-acquired token: only the token option decides', async () => {
    const { authedFetch } = await import('@/lib/api');
    await authedFetch('getLabsSnapshot', {
      method: 'POST',
      body: '{}',
      token: 'pre-acquired',
      headers: { Authorization: 'Bearer forged' },
    });
    expect(acquireApiToken).not.toHaveBeenCalled();
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer pre-acquired');
  });

  it('getJSON forwards a pre-acquired token and stays a GET', async () => {
    const { getJSON } = await import('@/lib/api');
    await getJSON('getAuthExpectations', { token: 'pre-acquired' });
    expect(acquireApiToken).not.toHaveBeenCalled();
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe('https://api.example.test/api/getAuthExpectations');
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer pre-acquired');
    expect('token' in init).toBe(false);
  });

  it('treats an empty token as absent rather than sending "Bearer "', async () => {
    const { authedFetch } = await import('@/lib/api');
    await authedFetch('getLabsSnapshot', { method: 'POST', body: '{}', token: '' });
    expect(acquireApiToken).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer acquired-here');
  });
});

describe('sendJSON', () => {
  it('sends the headers it is given, such as a settings save’s If-Match (#946), and still its own token', async () => {
    const { sendJSON } = await import('@/lib/api');
    await sendJSON(
      'cms/platform-settings/podcast-feeds',
      'PUT',
      { feeds: [] },
      { headers: { 'If-Match': '"v1"', Authorization: 'Bearer forged' } }
    );
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe('https://api.example.test/api/cms/platform-settings/podcast-feeds');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"feeds":[]}');
    expect(init.headers['If-Match']).toBe('"v1"');
    expect(init.headers.Authorization).toBe('Bearer acquired-here');
  });

  it('sends no extra header when given none', async () => {
    const { sendJSON } = await import('@/lib/api');
    await sendJSON('cms/platform-settings/podcast-feeds', 'PUT', { feeds: [] });
    const [[, init]] = fetch.mock.calls;
    expect(Object.keys(init.headers).sort()).toEqual(['Authorization', 'Content-Type']);
  });
});

describe('the Networking page’s timeouts (#1905)', () => {
  it('waits longer than the default for the calls that make several Cloudflare requests', async () => {
    const { timeoutForFunction } = await import('@/lib/api');
    expect(timeoutForFunction('cms/cloudflare/status')).toBe(35000);
    expect(timeoutForFunction('cms/cloudflare/purge')).toBe(35000);
    expect(timeoutForFunction('cms/cloudflare/dns')).toBe(50000);
    expect(timeoutForFunction('cms/security-findings')).toBe(80000);
    // A query string does not change the wait (#1907): the zone and the page ride on it.
    expect(timeoutForFunction('cms/cloudflare/dns?page=2')).toBe(50000);
    // The Doc vault's trash list rides on the same rule: 45 s, as `cms/doc-vault`.
    expect(timeoutForFunction('cms/doc-vault?view=trash')).toBe(45000);
    // An attached file, either way, waits up to two minutes; the document itself does not.
    expect(timeoutForFunction('cms/doc-vault/doc-1/attachments')).toBe(120000);
    expect(timeoutForFunction('cms/doc-vault/doc-1/attachments/att-1')).toBe(120000);
    expect(timeoutForFunction('cms/doc-vault/doc-1')).toBe(20000);
    // So does a session's sheet PDF; saving its profile is the ordinary wait.
    expect(timeoutForFunction('cms/session-catalog/example-session-a/sheet')).toBe(120000);
    expect(timeoutForFunction('cms/session-catalog/example-session-a/profile')).toBe(20000);
    // Reading a stored document for a form waits for a model: 60 s.
    expect(timeoutForFunction('cms/doc-vault/doc-1/scan')).toBe(60000);
    // So does writing notes about a stored file.
    expect(timeoutForFunction('cms/doc-vault/doc-1/notes')).toBe(60000);
    // Adding or removing a folder is a small write: the ordinary wait.
    expect(timeoutForFunction('cms/doc-vault/folders')).toBe(20000);
    expect(timeoutForFunction('cms/doc-vault/folders/remove')).toBe(20000);
    // Renaming one moves its documents: more than twice the 20 s the server gives itself.
    expect(timeoutForFunction('cms/doc-vault/folders/rename')).toBe(45000);
    expect(timeoutForFunction('cms/cloudflare/dns?zone=example.com&page=3')).toBe(50000);
    expect(timeoutForFunction('cms/cloudflare/status?zone=example.com')).toBe(35000);
    expect(timeoutForFunction(`cms/cloudflare/dns/${'a'.repeat(32)}?zone=example.com`)).toBe(50000);
    expect(timeoutForFunction('cms/cloudflare/settings/always_use_https')).toBe(50000);
    expect(timeoutForFunction(`cms/cloudflare/dns/${'a'.repeat(32)}`)).toBe(50000);
    expect(timeoutForFunction('cms/cloudflare/rulesets/phases/http_request_transform')).toBe(50000);
    // The list reads keep the default.
    expect(timeoutForFunction('cms/cloudflare/settings')).toBe(20000);
    expect(timeoutForFunction('cms/cloudflare/rulesets')).toBe(20000);
  });

  it('does not retry a Cloudflare write that failed', async () => {
    const { sendJSON } = await import('@/lib/api');
    fetch.mockImplementation(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: 'busy' }),
    }));
    await expect(
      sendJSON('cms/cloudflare/settings/brotli', 'PATCH', { value: 'on' })
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('a write the server accepted', () => {
  it('is announced with its route, and a refused one or a read is not', async () => {
    const { getJSON, postJSON, sendJSON } = await import('@/lib/api');
    const { onWrite } = await import('@/lib/writeEvents');
    const heard = [];
    const stop = onWrite((route) => heard.push(route));
    await postJSON('upsertSpeakerEvent', {});
    await sendJSON('cms/cert-tracker/abc', 'PUT', {});
    await getJSON('cms/cert-tracker');
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      headers: new Headers(),
      text: async () => '',
      json: async () => ({}),
    });
    await expect(postJSON('deleteSpeakerEvent', {})).rejects.toThrow();
    stop();
    await postJSON('upsertSpeakerEvent', {});
    expect(heard).toEqual(['upsertSpeakerEvent', 'cms/cert-tracker/abc']);
  });
});
