/**
 * Where the worker's secrets are kept (credentials.js). The Windows Credential
 * Manager itself cannot run here, so these tests check what the worker would hand
 * to Windows PowerShell: the secret only on standard input, never in the script or
 * on the command line, and a credential name the worker chose, never one from input.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { CredentialError, createCredentialStore, encodeScript, readScript, runPowerShell, writeScript } from './credentials.js';
import { FAKE_TOKEN } from '../test/fakes.js';

/** A recording stand-in for runPowerShell. */
function recorder(answer = { code: 0, stdout: '' }) {
  const calls = [];
  const run = async (script, input) => {
    calls.push({ script, input });
    return typeof answer === 'function' ? answer(script, input) : answer;
  };
  return { run, calls };
}

describe('on Windows', () => {
  test('store-token sends the token on standard input only', async () => {
    const { run, calls } = recorder();
    await createCredentialStore({ env: {}, platform: 'win32', run }).storeToken(FAKE_TOKEN);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].input, FAKE_TOKEN);
    assert.equal(calls[0].script.includes(FAKE_TOKEN), false);
    assert.match(calls[0].script, /CredWriteW/);
    assert.match(calls[0].script, /'HCW-AgenticAI-WorkerToken'/);
    assert.match(calls[0].script, /\$c\.Persist = 2/);
  });

  test('refuses to store something that is not a worker token', async () => {
    const { run, calls } = recorder();
    const store = createCredentialStore({ env: {}, platform: 'win32', run });
    for (const bad of ['', 'hcwaw_short', `${FAKE_TOKEN}x`, `x${FAKE_TOKEN}`, 'sk-example']) {
      await assert.rejects(store.storeToken(bad), CredentialError);
    }
    assert.equal(calls.length, 0);
  });

  test('reads the token from the Credential Manager, and says when there is none', async () => {
    const found = recorder({ code: 0, stdout: FAKE_TOKEN });
    assert.equal(await createCredentialStore({ env: {}, platform: 'win32', run: found.run }).readToken(), FAKE_TOKEN);
    assert.match(found.calls[0].script, /CredReadW\('HCW-AgenticAI-WorkerToken'/);
    assert.equal(found.calls[0].input, '');

    const none = recorder({ code: 3, stdout: '' });
    assert.equal(await createCredentialStore({ env: {}, platform: 'win32', run: none.run }).readToken(), null);
  });

  test('a stored value of the wrong shape is refused, without repeating it in the message', async () => {
    const { run } = recorder({ code: 0, stdout: 'not-a-token-value' });
    await assert.rejects(createCredentialStore({ env: {}, platform: 'win32', run }).readToken(), (error) => {
      assert.ok(error instanceof CredentialError);
      assert.equal(error.message.includes('not-a-token-value'), false);
      return true;
    });
  });

  test('the model key is optional and read from its own name', async () => {
    const { run, calls } = recorder({ code: 3 });
    assert.equal(await createCredentialStore({ env: {}, platform: 'win32', run }).readModelKey(), null);
    assert.match(calls[0].script, /'HCW-AgenticAI-ModelKey'/);
  });

  test('a credential name is never taken from outside the worker', () => {
    assert.throws(() => readScript("x'; Remove-Item C:\\ -Recurse; '"), CredentialError);
    assert.throws(() => writeScript('a b'), CredentialError);
  });

  test('PowerShell gets the script encoded on its command line, and the secret on standard input', async () => {
    const seen = {};
    const spawnFn = (file, args) => {
      seen.file = file;
      seen.args = args;
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = {
        end: (text) => {
          seen.stdin = text;
          setImmediate(() => {
            child.stdout.emit('data', Buffer.from('ok'));
            child.emit('close', 0);
          });
        },
      };
      return child;
    };
    const answer = await runPowerShell(writeScript('HCW-AgenticAI-WorkerToken'), FAKE_TOKEN, { env: { SystemRoot: 'C:\\Windows' }, spawnFn });
    assert.deepEqual(answer, { code: 0, stdout: 'ok' });
    assert.match(seen.file, /WindowsPowerShell.v1\.0.powershell\.exe$/);
    assert.equal(seen.args.join(' ').includes(FAKE_TOKEN), false);
    assert.equal(seen.args.at(-2), '-EncodedCommand');
    assert.equal(seen.args.at(-1), encodeScript(writeScript('HCW-AgenticAI-WorkerToken')));
    assert.equal(seen.stdin, `${FAKE_TOKEN}\n`);
  });
});

describe('on any computer', () => {
  test('off Windows, the environment variable is the source', async () => {
    const store = createCredentialStore({ env: { HCW_AGENTIC_WORKER_TOKEN: FAKE_TOKEN, HCW_AGENTIC_MODEL_KEY: 'example-key' }, platform: 'linux' });
    assert.equal(await store.readToken(), FAKE_TOKEN);
    assert.equal(await store.readModelKey(), 'example-key');
  });

  test('on Windows, the environment variable is ignored and only the Credential Manager is read', async () => {
    const env = { HCW_AGENTIC_WORKER_TOKEN: FAKE_TOKEN, HCW_AGENTIC_MODEL_KEY: 'example-key' };
    const none = recorder({ code: 3, stdout: '' });
    const store = createCredentialStore({ env, platform: 'win32', run: none.run });
    assert.equal(await store.readToken(), null);
    assert.equal(await store.readModelKey(), null);
    assert.equal(none.calls.length, 2);
  });

  test('without the Credential Manager and without the variable there is no token, and storing says why', async () => {
    const store = createCredentialStore({ env: {}, platform: 'linux' });
    assert.equal(await store.readToken(), null);
    await assert.rejects(store.storeToken(FAKE_TOKEN), CredentialError);
  });
});
