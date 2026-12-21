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
});

describe('check', () => {
  test('chooseModel takes the configured one, or the only one listed', () => {
    assert.deepEqual(chooseModel('a', ['b', 'c']), { model: 'a' });
    assert.deepEqual(chooseModel(null, ['b']), { model: 'b' });
    assert.ok(chooseModel(null, []).problem);
    assert.ok(chooseModel(null, ['b', 'c']).problem);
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
