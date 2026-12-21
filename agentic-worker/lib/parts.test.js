/**
 * The smaller parts: the log's filter (log.js), the model request (model.js), the
 * site client (site.js), the scheduled task script (task.js) and the check
 * command (check.js).
 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PROBE_JOB_ID, chooseModel, runCheck } from './check.js';
import { formatLine, safeValue } from './log.js';
import { buildModelRequest, stripReasoning } from './model.js';
import { createSiteClient, retryAfterMs } from './site.js';
import { psQuote, registerScript, taskArguments, unregisterScript } from './task.js';
import { FAKE_TOKEN, fakeSite } from '../test/fakes.js';
import { createModelClient } from './model.js';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const servers = [];
after(async () => {
  await Promise.all(servers.map((s) => s.close()));
});

describe('the log line', () => {
  test('keeps plain words and numbers, and drops anything else', () => {
    assert.equal(safeValue('aj-socialCaption-0001'), 'aj-socialCaption-0001');
    assert.equal(safeValue(42.4), '42');
    assert.equal(safeValue(true), 'true');
    assert.equal(safeValue(FAKE_TOKEN), '[dropped]');
    assert.equal(safeValue('a sentence with spaces'), '[dropped]');
    assert.equal(safeValue('C:\\Users\\example'), '[dropped]');
    assert.equal(safeValue({ a: 1 }), '[dropped]');
    assert.equal(safeValue('x'.repeat(101)), '[dropped]');
  });

  test('drops a field whose name is not on the list, and an event that is not', () => {
    const line = formatLine(new Date('2026-12-21T08:00:00Z'), 'info', 'result-sent', { status: 200, output: 'secret text', prompt: 'x', token: 'y' });
    assert.equal(line, '2026-12-21T08:00:00.000Z info result-sent status=200\n');
    assert.match(formatLine(new Date(0), 'info', 'made-up', {}), /unknown-event/);
  });
});

describe('the model request', () => {
  const job = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u', name: 'x', tool_calls: [] }], maxTokens: 400, temperature: 0.7, responseFormat: 'text' };

  test('passes on the messages, the limits and nothing else; never tools', () => {
    const body = buildModelRequest({ ...job, tools: [{ type: 'function' }], tool_choice: 'auto' }, 'example-local-model');
    assert.deepEqual(body, {
      model: 'example-local-model',
      messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
      stream: false,
      max_tokens: 400,
      temperature: 0.7,
    });
  });

  test('asks for JSON when the job does', () => {
    assert.deepEqual(buildModelRequest({ ...job, responseFormat: 'json' }, 'm').response_format, { type: 'json_object' });
  });

  test('refuses what it does not pass on', () => {
    for (const bad of [null, {}, { messages: [] }, { messages: [{ role: 'tool', content: 'x' }] }, { messages: [{ role: 'user', content: [{ type: 'image_url' }] }] }, { ...job, responseFormat: 'xml' }]) {
      assert.equal(buildModelRequest(bad, 'm'), null);
    }
  });

  test('takes a leading reasoning block off the answer', () => {
    assert.equal(stripReasoning('<think>plan it</think>\nThe caption.'), 'The caption.');
    assert.equal(stripReasoning('The caption <think>kept</think>'), 'The caption <think>kept</think>');
  });

  const answering = (choice) =>
    createModelClient({
      modelUrl: 'http://127.0.0.1:1/v1',
      model: 'm',
      getKey: async () => null,
      fetchFn: async () => new Response(JSON.stringify({ choices: [choice] }), { status: 200 }),
    });
  const ask = (client, responseFormat = 'text') => client.complete({ messages: [{ role: 'user', content: 'x' }], responseFormat }, { timeoutMs: 1000 });

  test('a reasoning block cut off before its closing tag is model-error, never the caption', async () => {
    for (const content of ['<think>still planning the caption and ran out', '  <THINK>no end', '<think>a</think><think>second, unfinished']) {
      assert.deepEqual(await ask(answering({ message: { content } })), { ok: false, code: 'model-error' }, content);
    }
    const done = await ask(answering({ message: { content: '<think>plan</think>The caption.' }, finish_reason: 'stop' }));
    assert.equal(done.output, 'The caption.');
  });

  test('an answer the model stopped at its length limit is model-error, for text and json jobs', async () => {
    for (const format of ['text', 'json']) {
      assert.deepEqual(await ask(answering({ message: { content: '{"caption": "half' }, finish_reason: 'length' }), format), { ok: false, code: 'model-error' });
    }
  });

  test('a model answer larger than the limit is not read whole, and is model-error', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(32);
    const endless = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
      },
    });
    const client = createModelClient({ modelUrl: 'http://127.0.0.1:1/v1', model: 'm', getKey: async () => null, fetchFn: async () => new Response(endless, { status: 200 }) });
    assert.deepEqual(await ask(client), { ok: false, code: 'model-error' });
    assert.ok(pulled < 40, `read ${pulled} chunks`);
  });

  test('when localhost stops pointing only at this computer, the model is not called', async () => {
    let called = 0;
    const client = createModelClient({
      modelUrl: 'http://localhost:8080/v1',
      model: 'm',
      getKey: async () => null,
      resolve: async () => [{ address: '10.0.0.5' }],
      fetchFn: async () => {
        called += 1;
        return new Response('{}');
      },
    });
    assert.deepEqual(await ask(client), { ok: false, code: 'model-unreachable' });
    await assert.rejects(client.listModels());
    assert.equal(called, 0);
  });

  test('connects to the address localhost resolved to at the time of the call', async () => {
    const urls = [];
    const client = createModelClient({
      modelUrl: 'http://localhost:8080/v1',
      model: 'm',
      getKey: async () => null,
      resolve: async () => [{ address: '127.0.0.1' }],
      fetchFn: async (url) => {
        urls.push(url);
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
      },
    });
    await ask(client);
    assert.deepEqual(urls, ['http://127.0.0.1:8080/v1/chat/completions']);
  });

  test('refuses to follow a redirect from the model server', async () => {
    let options;
    const client = createModelClient({
      modelUrl: 'http://127.0.0.1:1/v1',
      model: 'm',
      getKey: async () => 'example-key',
      fetchFn: async (_url, o) => {
        options = o;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
      },
    });
    const outcome = await client.complete({ messages: [{ role: 'user', content: 'x' }] }, { timeoutMs: 1000 });
    assert.equal(outcome.ok, true);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer example-key');
  });
});

describe('the model client and a proxy in the environment', () => {
  test('a model call goes straight to the model server even when NODE_USE_ENV_PROXY and HTTP_PROXY are set', async () => {
    const hits = [];
    const listen = (name) =>
      new Promise((resolve) => {
        const server = createServer((req, res) => {
          hits.push(name);
          req.resume();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ data: [{ id: 'example-local-model' }], choices: [{ message: { content: 'ok' } }] }));
        });
        server.listen(0, '127.0.0.1', () => resolve(server));
      });
    const model = await listen('model');
    const proxy = await listen('proxy');
    servers.push({ close: () => new Promise((r) => model.close(() => r())) }, { close: () => new Promise((r) => proxy.close(() => r())) });
    const modelJs = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'model.js')).href;
    const code = `import { createModelClient } from ${JSON.stringify(modelJs)};
const c = createModelClient({ modelUrl: 'http://127.0.0.1:${model.address().port}/v1', model: 'm', getKey: async () => 'example-key' });
await c.listModels();
const o = await c.complete({ messages: [{ role: 'user', content: 'x' }] }, { timeoutMs: 5000 });
process.stdout.write(String(o.ok));`;
    const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
    const env = { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: proxyUrl, http_proxy: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: '', no_proxy: '' };
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { env, timeout: 20_000 });
    assert.equal(stdout, 'true');
    assert.deepEqual(hits, ['model', 'model']);
  });
});

describe('the site client', () => {
  test('sends the token as a bearer token to the four routes, refuses redirects, and never builds a path from a strange job id', async () => {
    const seen = [];
    const client = createSiteClient({
      siteUrl: 'https://example.com/api',
      getToken: async () => FAKE_TOKEN,
      fetchFn: async (url, options) => {
        seen.push({ url, options });
        return new Response(null, { status: 204 });
      },
    });
    await client.claim({});
    assert.equal(seen[0].url, 'https://example.com/api/agentic/v1/claim');
    assert.equal(seen[0].options.redirect, 'error');
    assert.equal(seen[0].options.headers.Authorization, `Bearer ${FAKE_TOKEN}`);
    assert.throws(() => client.heartbeat('../../cms/content', 'lease-0000'));
  });

  test('a call that cannot reach the site answers status 0 with the kind of failure only', async () => {
    const client = createSiteClient({
      siteUrl: 'https://example.com/api',
      getToken: async () => FAKE_TOKEN,
      fetchFn: async () => {
        const error = new TypeError('fetch failed: something with details');
        error.cause = { code: 'ECONNREFUSED' };
        throw error;
      },
    });
    assert.deepEqual(await client.claim({}), { status: 0, code: 'ECONNREFUSED', body: null, retryAfterMs: null });
  });

  test('a site answer larger than 256 kB is not read whole, and reads as no body', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(32);
    const endless = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
      },
    });
    const client = createSiteClient({ siteUrl: 'https://example.com/api', getToken: async () => FAKE_TOKEN, fetchFn: async () => new Response(endless, { status: 200 }) });
    const answer = await client.claim({});
    assert.equal(answer.status, 200);
    assert.equal(answer.body, null);
    assert.ok(pulled < 10, `read ${pulled} chunks`);
  });

  test('Retry-After is read in seconds and kept between 1 second and 5 minutes', () => {
    assert.equal(retryAfterMs('30'), 30_000);
    assert.equal(retryAfterMs('0.2'), 1_000);
    assert.equal(retryAfterMs('9999'), 300_000);
    assert.equal(retryAfterMs(null), null);
    assert.equal(retryAfterMs('soon'), null);
  });
});

describe('the scheduled task', () => {
  const paths = { nodePath: 'C:\\Program Files\\nodejs\\node.exe', scriptPath: "C:\\Users\\o'example\\AppData\\Local\\HCW\\agentic-worker\\app\\index.js", workingDirectory: 'C:\\x' };

  test('quotes paths the PowerShell way', () => {
    assert.equal(psQuote("o'example"), "'o''example'");
    assert.equal(taskArguments(paths), `-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "& 'C:\\Program Files\\nodejs\\node.exe' 'C:\\Users\\o''example\\AppData\\Local\\HCW\\agentic-worker\\app\\index.js' run"`);
  });

  test('runs as the signed-in user, at sign-in, with no time limit, hidden, one copy at a time', () => {
    const script = registerScript({ ...paths, env: { SystemRoot: 'C:\\Windows' } });
    for (const part of [
      '-AtLogOn -User $user',
      '-LogonType Interactive -RunLevel Limited',
      '-ExecutionTimeLimit ([TimeSpan]::Zero)',
      '-MultipleInstances IgnoreNew',
      '-RestartCount 3',
      "-TaskName 'HCW Agentic AI worker'",
      'Start-ScheduledTask',
      '-WindowStyle Hidden',
    ]) {
      assert.ok(script.includes(part), part);
    }
    assert.match(unregisterScript(), /Unregister-ScheduledTask -TaskName 'HCW Agentic AI worker' -Confirm:\$false/);
  });

  test('stops a running copy before it registers and starts the task, so the new program and settings are used', () => {
    const script = registerScript({ ...paths, env: { SystemRoot: 'C:\\Windows' } });
    const stop = script.indexOf("Stop-ScheduledTask -TaskName 'HCW Agentic AI worker' -ErrorAction SilentlyContinue");
    assert.ok(stop > 0, 'stops the task');
    assert.ok(script.indexOf('Get-ScheduledTask') < stop, 'only when it exists');
    assert.ok(stop < script.indexOf('Register-ScheduledTask'), 'before registering');
    assert.ok(script.indexOf('Register-ScheduledTask') < script.indexOf('Start-ScheduledTask'), 'then starts it');
  });
});

describe('check', () => {
  test('chooseModel takes the configured one, or the only one listed', () => {
    assert.deepEqual(chooseModel('a', ['b', 'c']), { model: 'a' });
    assert.deepEqual(chooseModel(null, ['b']), { model: 'b' });
    assert.ok(chooseModel(null, []).problem);
    assert.match(chooseModel(null, ['b', 'c']).problem, /lists 2 models \(b, c\)/);
  });

  test('proves the token with a heartbeat for a job no one has, never a claim, and never prints the token', async () => {
    const site = await fakeSite({ heartbeat: () => ({ status: 404, body: { error: 'not-found' } }) });
    servers.push(site);
    const printed = [];
    const config = { configPath: '/x/config.json', siteUrl: site.siteUrl, modelUrl: 'http://127.0.0.1:8080/v1', model: null };
    const ok = await runCheck({
      config,
      store: { readToken: async () => FAKE_TOKEN },
      makeModel: () => ({ listModels: async () => ({ status: 200, ids: ['example-local-model'] }) }),
      makeSite: (getToken) => createSiteClient({ siteUrl: site.siteUrl, getToken }),
      print: (line) => printed.push(line),
    });
    assert.equal(ok, true, printed.join('\n'));
    assert.equal(site.of('claim').length, 0);
    assert.equal(site.of('heartbeat')[0].jobId, PROBE_JOB_ID);
    assert.equal(printed.join('\n').includes(FAKE_TOKEN), false);
    assert.match(printed.join('\n'), /Model used: example-local-model/);
  });

  test('says what to fix when the token is refused or the model server is down', async () => {
    const site = await fakeSite({ heartbeat: () => ({ status: 401, body: { error: 'unauthenticated' } }) });
    servers.push(site);
    const printed = [];
    const ok = await runCheck({
      config: { configPath: '/x', siteUrl: site.siteUrl, modelUrl: 'http://127.0.0.1:8080/v1', model: 'm' },
      store: { readToken: async () => FAKE_TOKEN },
      makeModel: () => ({
        listModels: async () => {
          throw new Error('down');
        },
      }),
      makeSite: (getToken) => createSiteClient({ siteUrl: site.siteUrl, getToken }),
      print: (line) => printed.push(line),
    });
    assert.equal(ok, false);
    assert.match(printed.join('\n'), /FIX {3}The local model server did not answer/);
    assert.match(printed.join('\n'), /FIX {3}The site refused the token/);
  });
});
