/**
 * The worker's settings (config.js): above all, that the local model's address
 * must be the worker's own computer (ADR 0052, section 6), and that the site's
 * address must be HTTPS.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, checkLoopbackResolves, checkModelUrl, checkSiteUrl, configPath, isLoopbackAddress, loadConfig, pinnedModelUrl } from './config.js';

const fileWith = (settings) => () => JSON.stringify(settings);
const noFile = () => {
  const error = new Error('missing');
  error.code = 'ENOENT';
  throw error;
};

describe('the local model address', () => {
  test('is accepted on this computer', () => {
    assert.equal(checkModelUrl('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1');
    assert.equal(checkModelUrl('http://localhost:1234/v1/'), 'http://localhost:1234/v1');
    assert.equal(checkModelUrl('http://[::1]:8080/v1'), 'http://[::1]:8080/v1');
    assert.equal(checkModelUrl('http://LOCALHOST:8080/v1'), 'http://localhost:8080/v1');
  });

  test('is refused anywhere else, however it is written', () => {
    for (const url of [
      'http://192.168.1.20:8080/v1',
      'http://10.0.0.5/v1',
      'http://0.0.0.0:8080/v1',
      'http://127.0.0.2:8080/v1',
      'http://example.com/v1',
      'http://localhost.example.com/v1',
      'http://127.0.0.1.example.com/v1',
      'http://[::ffff:c0a8:0114]/v1',
    ]) {
      assert.throws(() => checkModelUrl(url), ConfigError, url);
    }
  });

  test('is checked after the address is parsed, so another spelling of 127.0.0.1 is still this computer', () => {
    // The web address parser turns the number 2130706433 into 127.0.0.1.
    assert.equal(checkModelUrl('http://2130706433/v1'), 'http://127.0.0.1/v1');
  });

  test('is refused with a user name, a password, a query or another scheme', () => {
    for (const url of ['http://user:pass@127.0.0.1/v1', 'http://127.0.0.1/v1?x=1', 'http://127.0.0.1/v1#a', 'file:///C:/model', 'ftp://127.0.0.1/']) {
      assert.throws(() => checkModelUrl(url), ConfigError, url);
    }
    assert.throws(() => checkModelUrl(''), ConfigError);
    assert.throws(() => checkModelUrl(undefined), ConfigError);
  });

  test('localhost is refused when this computer resolves it somewhere else', async () => {
    await checkLoopbackResolves('http://localhost:8080/v1', async () => [{ address: '127.0.0.1' }, { address: '::1' }]);
    await assert.rejects(checkLoopbackResolves('http://localhost:8080/v1', async () => [{ address: '10.0.0.5' }]), ConfigError);
    await assert.rejects(checkLoopbackResolves('http://localhost:8080/v1', async () => [{ address: '127.0.0.1' }, { address: '192.168.1.2' }]), ConfigError);
    await assert.rejects(checkLoopbackResolves('http://localhost:8080/v1', async () => []), ConfigError);
    // A literal address needs no lookup.
    await checkLoopbackResolves('http://127.0.0.1:8080/v1', async () => {
      throw new Error('should not be called');
    });
  });

  test('each call connects to the checked address: localhost is looked up every time and replaced by what it resolves to', async () => {
    assert.equal(await pinnedModelUrl('http://127.0.0.1:8080/v1', async () => {
      throw new Error('a literal address needs no lookup');
    }), 'http://127.0.0.1:8080/v1');
    assert.equal(await pinnedModelUrl('http://localhost:8080/v1', async () => [{ address: '127.0.0.1' }]), 'http://127.0.0.1:8080/v1');
    assert.equal(await pinnedModelUrl('http://localhost:8080/v1', async () => [{ address: '::1' }, { address: '127.0.0.1' }]), 'http://[::1]:8080/v1');
    await assert.rejects(pinnedModelUrl('http://localhost:8080/v1', async () => [{ address: '127.0.0.1' }, { address: '10.0.0.5' }]), ConfigError);
  });

  test('isLoopbackAddress', () => {
    for (const a of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) assert.equal(isLoopbackAddress(a), true, a);
    for (const a of ['10.0.0.1', '0.0.0.0', '::', '192.168.0.1', '128.0.0.1']) assert.equal(isLoopbackAddress(a), false, a);
  });
});

describe('the site address', () => {
  test('must be HTTPS, even to this computer', () => {
    assert.equal(checkSiteUrl('https://api-azure.hybridcloudworks.com/api/'), 'https://api-azure.hybridcloudworks.com/api');
    for (const url of ['http://api-azure.hybridcloudworks.com/api', 'http://127.0.0.1:7071/api', 'http://localhost:7071/api', 'http://[::1]:7071/api', 'https://user:pw@example.com/api']) {
      assert.throws(() => checkSiteUrl(url), ConfigError, url);
    }
  });

  test('plain HTTP is accepted only with the test-only setting, and only to a literal loopback address', () => {
    const allow = { allowHttpLoopback: true };
    assert.equal(checkSiteUrl('http://127.0.0.1:7071/api', allow), 'http://127.0.0.1:7071/api');
    assert.equal(checkSiteUrl('http://[::1]:7071/api', allow), 'http://[::1]:7071/api');
    assert.throws(() => checkSiteUrl('http://localhost:7071/api', allow), ConfigError);
    assert.throws(() => checkSiteUrl('http://example.com/api', allow), ConfigError);
    const read = (env) => loadConfig({ env, platform: 'linux', readFile: fileWith({ modelUrl: 'http://127.0.0.1/v1', siteUrl: 'http://127.0.0.1:7071/api' }) });
    assert.throws(() => read({}), ConfigError);
    assert.equal(read({ HCW_AGENTIC_TEST_ALLOW_HTTP_SITE: '1' }).siteUrl, 'http://127.0.0.1:7071/api');
  });
});

describe('loadConfig', () => {
  test('reads the file, takes the defaults, and lets an environment variable win', () => {
    const config = loadConfig({
      env: { HCW_AGENTIC_CONFIG: '/x/config.json', HCW_AGENTIC_MODEL: 'from-env' },
      platform: 'linux',
      readFile: fileWith({ modelUrl: 'http://127.0.0.1:8080/v1', model: 'from-file' }),
    });
    assert.equal(config.siteUrl, 'https://api-azure.hybridcloudworks.com/api');
    assert.equal(config.modelUrl, 'http://127.0.0.1:8080/v1');
    assert.equal(config.model, 'from-env');
    assert.equal(config.pollIdleMs, 30_000);
    assert.equal(config.pollIdleMaxMs, 120_000);
  });

  test('refuses a model address on another computer, from the file or from the environment', () => {
    assert.throws(() => loadConfig({ env: {}, platform: 'linux', readFile: fileWith({ modelUrl: 'http://192.168.1.20:8080/v1' }) }), ConfigError);
    assert.throws(
      () => loadConfig({ env: { HCW_AGENTIC_MODEL_URL: 'http://example.com/v1' }, platform: 'linux', readFile: fileWith({ modelUrl: 'http://127.0.0.1:8080/v1' }) }),
      ConfigError
    );
  });

  test('refuses to start without a model address, and with bad JSON', () => {
    assert.throws(() => loadConfig({ env: {}, platform: 'linux', readFile: noFile }), ConfigError);
    assert.throws(() => loadConfig({ env: {}, platform: 'linux', readFile: () => '{not json' }), ConfigError);
    assert.throws(() => loadConfig({ env: {}, platform: 'linux', readFile: () => '[]' }), ConfigError);
  });

  test('reads a file saved with a byte-order mark (as Windows PowerShell 5.1 writes UTF-8)', () => {
    const config = loadConfig({ env: {}, platform: 'linux', readFile: () => `\uFEFF${JSON.stringify({ modelUrl: 'http://127.0.0.1:8080/v1' })}` });
    assert.equal(config.modelUrl, 'http://127.0.0.1:8080/v1');
  });

  test('never polls faster than the contract allows', () => {
    assert.throws(() => loadConfig({ env: {}, platform: 'linux', readFile: fileWith({ modelUrl: 'http://127.0.0.1/v1', pollIdleMs: 1000 }) }), ConfigError);
  });

  test('puts the config and the log under LOCALAPPDATA on Windows', () => {
    const env = { LOCALAPPDATA: 'C:\\Users\\example\\AppData\\Local' };
    assert.match(configPath(env, 'win32'), /HCW.agentic-worker.config\.json$/);
    const config = loadConfig({ env, platform: 'win32', readFile: fileWith({ modelUrl: 'http://127.0.0.1:8080/v1' }) });
    assert.match(config.logPath, /HCW.agentic-worker.worker\.log$/);
  });
});
