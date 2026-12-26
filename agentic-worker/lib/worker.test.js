/**
 * The worker's loop (worker.js) against a fake site and a fake local model, both
 * real HTTP servers on 127.0.0.1 (testing.js), so the fetch code that runs on the
 * worker's computer is the code under test. Timings are cut to milliseconds through
 * the worker's options and the claim's own heartbeatEveryMs and leaseRemainingMs.
 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from './log.js';
import { createModelClient } from './model.js';
import { createSiteClient } from './site.js';
import { createWorker, errorWait, idleWait, readClaim, reportedName } from './worker.js';
import {
  FAKE_JOB_ID,
  FAKE_LEASE_ID,
  FAKE_TOKEN,
  SECRET_OUTPUT,
  SECRET_PROMPT,
  claimAnswer,
  fakeModel,
  fakeSite,
  memoryLogger,
  waitFor,
} from '../test/fakes.js';

const FAST = { pollIdleMs: 10, pollIdleMaxMs: 40, modelTimeoutMs: 5_000, resultRetryFirstMs: 10, resultRetryMaxMs: 20 };
const servers = [];
after(async () => {
  await Promise.all(servers.map((s) => s.close()));
});

/** A worker wired to fresh fakes. `claims` is a list of claim answers given in turn, then 204. */
async function setup({ claims = [claimAnswer()], site: routes = {}, model: modelOptions = {}, log = memoryLogger(), options = {}, token = FAKE_TOKEN } = {}) {
  let n = 0;
  const site = await fakeSite({ claim: () => claims[n++] ?? { status: 204 }, ...routes });
  const model = await fakeModel(modelOptions);
  servers.push(site, model);
  let forgotten = 0;
  const worker = createWorker({
    site: createSiteClient({ siteUrl: site.siteUrl, getToken: async () => token }),
    model: createModelClient({ modelUrl: model.modelUrl, model: 'example-local-model', getKey: async () => null }),
    log,
    reported: { model: 'example-local-model', workerVersion: '0.1.0' },
    forgetToken: () => {
      forgotten += 1;
    },
    options: { ...FAST, ...options },
  });
  return { site, model, worker, log, forgotten: () => forgotten };
}

/** Run the worker until `until()` holds, then stop it and wait for it to finish. */
async function runUntil(worker, until, ms = 3000) {
  const stop = new AbortController();
  const done = worker.run(stop.signal);
  try {
    await waitFor(until, ms);
  } finally {
    stop.abort();
    await done;
  }
}

describe('the happy path', () => {
  test('claims, heartbeats while the model works, sends the answer once, then goes back to claiming', async () => {
    const { site, model, worker } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 30 })],
      model: { delayMs: 150 },
    });
    // Keep the worker running for five heartbeat times after the result arrived, so
    // a heartbeat timer that was never stopped would be seen.
    await runUntil(worker, () => site.of('result').length === 1 && site.of('claim').length >= 2 && Date.now() - site.of('result')[0].at >= 150);

    const [claim] = site.of('claim');
    assert.equal(claim.authorization, `Bearer ${FAKE_TOKEN}`);
    assert.deepEqual(claim.body, { workerVersion: '0.1.0', model: 'example-local-model', capabilities: ['text', 'json'], contractVersions: [1] });

    assert.ok(site.of('heartbeat').length >= 2, 'heartbeats while the model works');
    for (const beat of site.of('heartbeat')) assert.deepEqual(beat.body, { leaseId: FAKE_LEASE_ID });

    const [result] = site.of('result');
    assert.equal(result.jobId, FAKE_JOB_ID);
    assert.equal(result.body.leaseId, FAKE_LEASE_ID);
    assert.equal(result.body.status, 'succeeded');
    assert.equal(result.body.output, SECRET_OUTPUT);
    assert.equal(result.body.model, 'example-local-model');
    assert.match(result.body.resultId, /^[0-9a-f-]{36}$/);
    assert.equal(result.body.usage.inputTokens, 12);
    assert.equal(result.body.usage.outputTokens, 5);
    assert.ok(result.body.usage.durationMs >= 100);

    const [chat] = model.chats();
    assert.deepEqual(chat.body.messages, [{ role: 'user', content: SECRET_PROMPT }]);
    assert.equal(chat.body.max_tokens, 400);
    assert.equal(chat.body.temperature, 0.7);
    assert.equal('tools' in chat.body, false);
    assert.equal('tool_choice' in chat.body, false);

    // By the order the calls reached the site, not by their times: the worker never
    // has a heartbeat and a result on their way together, so the order it sent them
    // in is the order they arrive in.
    const heartbeatsAfterResult = site.calls.slice(site.calls.indexOf(result) + 1).filter((c) => c.route === 'heartbeat');
    assert.equal(heartbeatsAfterResult.length, 0, 'no heartbeat is sent once the result is on its way and then settled');
    assert.equal(site.of('release').length, 0);
  });

  test('takes no job while the local model server is down', async () => {
    const { site, model, worker, log } = await setup();
    await model.close();
    const stop = new AbortController();
    const done = worker.run(stop.signal);
    await waitFor(() => log.events().filter((e) => e === 'wait').length >= 2);
    stop.abort();
    await done;
    assert.equal(site.of('claim').length, 0);
    assert.equal(log.entries.find((e) => e.event === 'wait').fields.code, 'model-not-ready');
  });
});

describe('the lease', () => {
  test('a heartbeat answered 409 stops the model call, and no result is sent', async () => {
    const { site, model, worker, log } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: { heartbeat: () => ({ status: 409, body: { error: 'lease-lost' } }) },
      model: { delayMs: 2_000 },
    });
    await runUntil(worker, () => model.aborted.length === 1 && site.of('claim').length >= 2);
    assert.equal(site.of('result').length, 0);
    assert.equal(site.of('release').length, 0);
    assert.ok(log.events().includes('lease-lost'));
  });

  test('a heartbeat answered 404 is handled the same way', async () => {
    const { site, model, worker } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: { heartbeat: () => ({ status: 404, body: { error: 'not-found' } }) },
      model: { delayMs: 2_000 },
    });
    await runUntil(worker, () => model.aborted.length === 1);
    assert.equal(site.of('result').length, 0);
  });

  test('a failed heartbeat (503) does not stop the job', async () => {
    const { site, worker } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: { heartbeat: () => ({ status: 503, body: { error: 'unavailable' } }) },
      model: { delayMs: 120 },
    });
    await runUntil(worker, () => site.of('result').length === 1);
    assert.equal(site.of('result')[0].body.status, 'succeeded');
  });

  test('result retries keep the same resultId while the lease has time, then make one more try, timed by the steady clock', async () => {
    const leaseRemainingMs = 150;
    const { site, worker, log } = await setup({
      claims: [claimAnswer({ leaseRemainingMs, heartbeatEveryMs: 60_000 })],
      site: { result: () => ({ status: 503, body: { error: 'unavailable' } }) },
    });
    const started = Date.now();
    await runUntil(worker, () => log.events().includes('result-given-up'));
    const results = site.of('result');
    assert.ok(results.length >= 3, `tried ${results.length} times`);
    assert.equal(new Set(results.map((r) => r.body.resultId)).size, 1, 'one resultId for every try');
    const last = results.at(-1);
    assert.ok(last.at - started >= leaseRemainingMs - 20, 'the last try comes after the lease ran out');
    assert.ok(results.at(-2).at - started < leaseRemainingMs + 100, 'only one try after the lease ran out');
    assert.equal(log.entries.filter((e) => e.event === 'result-retry' && e.fields.code === 'lease-ended').length, 1);
  });

  test('each heartbeat resets the lease time from its own leaseRemainingMs', async () => {
    // The claim gives a lease of 60 ms, the heartbeats extend it to 5 s; the result
    // keeps failing, so the worker retries until the extended lease would end.
    const { site, worker } = await setup({
      claims: [claimAnswer({ leaseRemainingMs: 60, heartbeatEveryMs: 20 })],
      site: {
        heartbeat: () => ({ status: 200, body: { leaseRemainingMs: 5_000 } }),
        result: (_call, calls) => (calls.filter((c) => c.route === 'result').length < 6 ? { status: 502 } : { status: 200, body: { status: 'succeeded' } }),
      },
      model: { delayMs: 80 },
    });
    await runUntil(worker, () => site.of('result').length === 6);
    assert.equal(new Set(site.of('result').map((r) => r.body.resultId)).size, 1);
  });
});

describe('the result', () => {
  test('a lost answer is sent again with the same resultId, and the second 200 settles it', async () => {
    const { site, worker } = await setup({
      site: { result: (_c, calls) => (calls.filter((c) => c.route === 'result').length === 1 ? { status: 503 } : { status: 200, body: { status: 'succeeded' } }) },
    });
    await runUntil(worker, () => site.of('result').length === 2 && site.of('claim').length >= 2);
    const [first, second] = site.of('result');
    assert.equal(first.body.resultId, second.body.resultId);
    assert.deepEqual(first.body, second.body);
  });

  test('no heartbeat is sent while a try of the result is on its way, and a heartbeat on its way is waited for', async () => {
    // The site takes 100 ms over each call, far longer than the 20 ms between
    // heartbeats, so a heartbeat timer left running would cross the result.
    let open = 0;
    const crossed = [];
    const slow = (answer) => async (call) => {
      if (open > 0) crossed.push(call.route);
      open += 1;
      await new Promise((r) => setTimeout(r, 100));
      open -= 1;
      return answer;
    };
    const { site, worker, log } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: { heartbeat: slow({ status: 200, body: { leaseRemainingMs: 300_000 } }), result: slow({ status: 200, body: { status: 'succeeded' } }) },
      // The model answers while the first heartbeat is still on its way.
      model: { delayMs: 60 },
    });
    await runUntil(worker, () => site.of('result').length === 1 && site.of('claim').length >= 2 && Date.now() - site.of('result')[0].at >= 250);
    assert.ok(site.of('heartbeat').length >= 1, 'a heartbeat was sent while the model worked');
    assert.deepEqual(crossed, [], 'a heartbeat and a result were on their way together');
    const afterResult = site.calls.slice(site.calls.indexOf(site.of('result')[0]) + 1).filter((c) => c.route === 'heartbeat');
    assert.equal(afterResult.length, 0, 'no heartbeat after the result');
    assert.equal(log.events().includes('lease-lost'), false);
  });

  test('a result the site finished the job on but answered 503 is sent again, though a heartbeat is then answered 409', async () => {
    // The site finishes the job before it answers the result. Here its first answer
    // is a 503 (the write after the job failed), and from then on a heartbeat is
    // answered 409, as the site answers one for a finished job.
    let finished = false;
    const { site, worker, log } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: {
        heartbeat: () => (finished ? { status: 409, body: { error: 'lease-lost' } } : { status: 200, body: { leaseRemainingMs: 300_000 } }),
        result: async (_call, calls) => {
          finished = true;
          await new Promise((r) => setTimeout(r, 60));
          return calls.filter((c) => c.route === 'result').length <= 2 ? { status: 503, body: { error: 'unavailable' } } : { status: 200, body: { status: 'succeeded' } };
        },
      },
      options: { resultRetryFirstMs: 60, resultRetryMaxMs: 60 },
    });
    await runUntil(worker, () => log.events().includes('result-sent') || log.events().includes('result-given-up'));
    const [first, second, third] = site.of('result');
    assert.equal(site.of('result').length, 3, 'the result was sent again, twice');
    assert.equal(new Set([first, second, third].map((r) => r.body.resultId)).size, 1);
    // The 409 heartbeat came between the first try and the second, which also failed:
    // the third try shows that the 409 did not end the tries.
    const between = site.calls.slice(site.calls.indexOf(first) + 1, site.calls.indexOf(second));
    assert.equal(between.filter((c) => c.route === 'heartbeat').length, 1, 'one heartbeat, answered 409, between the tries');
    assert.equal(site.calls.slice(site.calls.indexOf(second)).filter((c) => c.route === 'heartbeat').length, 0, 'and none after it');
    assert.ok(log.events().includes('heartbeat-stopped'));
    assert.equal(log.events().includes('lease-lost'), false, 'not written down as a lost lease');
    assert.ok(log.events().includes('result-sent'));
    assert.equal(log.events().includes('result-given-up'), false);
    assert.equal(site.of('release').length, 0);
  });

  test('a heartbeat answered 409 just as the model answers stops the result from being sent', async () => {
    // The heartbeat is on its way when the model answers; the result waits for it,
    // and its 409 means the job is no longer this worker's.
    const { site, worker, log } = await setup({
      claims: [claimAnswer({ heartbeatEveryMs: 20 })],
      site: {
        heartbeat: async () => {
          await new Promise((r) => setTimeout(r, 400));
          return { status: 409, body: { error: 'lease-lost' } };
        },
      },
      model: { delayMs: 80 },
    });
    await runUntil(worker, () => log.events().includes('lease-lost') && site.of('claim').length >= 2);
    assert.ok(log.events().includes('model-call'), 'the model had answered before the heartbeat did');
    assert.equal(site.of('result').length, 0);
    assert.equal(site.of('release').length, 0);
  });

  test('409 and 422 end the job without another try', async () => {
    for (const answer of [{ status: 409, body: { error: 'already-finished' } }, { status: 422, body: { error: 'invalid-output' } }]) {
      const { site, worker } = await setup({ site: { result: () => answer } });
      await runUntil(worker, () => site.of('claim').length >= 2);
      assert.equal(site.of('result').length, 1);
    }
  });

  test('a 400 on the result hands the job back as unsupported-contract, so it is not claimed and run again', async () => {
    // Like the real site, the fake hands the same job back while this worker still holds it.
    let held = true;
    const { site, model, worker } = await setup({
      claims: [claimAnswer(), claimAnswer(), claimAnswer()],
      site: {
        claim: () => (held ? claimAnswer() : { status: 204 }),
        result: () => ({ status: 400, body: { error: 'invalid-request' } }),
        release: () => {
          held = false;
          return { status: 200, body: { status: 'queued' } };
        },
      },
    });
    await runUntil(worker, () => site.of('release').length === 1 && site.of('claim').length >= 2);
    assert.equal(site.of('result').length, 1);
    assert.equal(model.chats().length, 1);
    assert.deepEqual(site.of('release')[0].body, { leaseId: FAKE_LEASE_ID, reason: 'unsupported-contract' });
  });

  test('a model error is sent as a failed result with its code and no text', async () => {
    const { site, worker } = await setup({ model: { complete: () => ({ status: 500, body: { error: { message: 'boom C:\\Users\\example' } } }) } });
    await runUntil(worker, () => site.of('result').length === 1);
    const { body } = site.of('result')[0];
    assert.equal(body.status, 'failed');
    assert.deepEqual(body.error, { code: 'model-error' });
    assert.equal('output' in body, false);
  });

  test('an answer larger than the site takes is sent as output-too-large', async () => {
    const big = 'x'.repeat(16_385);
    const { site, worker } = await setup({ model: { complete: () => ({ status: 200, body: { choices: [{ message: { content: big } }] } }) } });
    await runUntil(worker, () => site.of('result').length === 1);
    assert.deepEqual(site.of('result')[0].body.error, { code: 'output-too-large' });
  });

  test('a job with a message the worker does not pass on is unsupported-request, and the model is not called', async () => {
    const request = { messages: [{ role: 'tool', content: 'x' }], maxTokens: 10, responseFormat: 'text' };
    const { site, model, worker } = await setup({ claims: [claimAnswer({ request })] });
    await runUntil(worker, () => site.of('result').length === 1);
    assert.deepEqual(site.of('result')[0].body.error, { code: 'unsupported-request' });
    assert.equal(model.chats().length, 0);
  });
});

describe('releases', () => {
  test('shutting down during the model call releases the job with reason shutting-down, and sends no result', async () => {
    const { site, model, worker } = await setup({ model: { delayMs: 5_000 } });
    const stop = new AbortController();
    const done = worker.run(stop.signal);
    await waitFor(() => model.chats().length === 1);
    stop.abort();
    await done;
    assert.equal(site.of('result').length, 0);
    const [release] = site.of('release');
    assert.deepEqual(release.body, { leaseId: FAKE_LEASE_ID, reason: 'shutting-down' });
    assert.equal(release.jobId, FAKE_JOB_ID);
  });

  test('a job of a contract version the worker does not know is released as unsupported-contract', async () => {
    const { site, model, worker } = await setup({ claims: [claimAnswer({ contractVersion: 2 })] });
    await runUntil(worker, () => site.of('release').length === 1);
    assert.equal(site.of('release')[0].body.reason, 'unsupported-contract');
    assert.equal(model.chats().length, 0);
  });
});

describe('waiting between claims', () => {
  test('30 seconds when idle, 2 minutes after ten empty answers in a row (the contract numbers)', () => {
    const contract = { pollIdleMs: 30_000, pollIdleMaxMs: 120_000 };
    assert.equal(idleWait(1, contract), 30_000);
    assert.equal(idleWait(9, contract), 30_000);
    assert.equal(idleWait(10, contract), 120_000);
    assert.equal(errorWait(1, contract), 30_000);
    assert.equal(errorWait(2, contract), 60_000);
    assert.equal(errorWait(3, contract), 120_000);
    assert.equal(errorWait(50, contract), 120_000);
  });

  test('the loop slows down after ten empty claims and speeds up again after a job', async () => {
    const claims = Array.from({ length: 12 }, () => ({ status: 204 }));
    claims.push(claimAnswer(), { status: 204 });
    const { worker, log } = await setup({ claims });
    await runUntil(worker, () => log.entries.filter((e) => e.event === 'idle').length >= 13);
    const waits = log.entries.filter((e) => e.event === 'idle').map((e) => e.fields.waitMs);
    assert.deepEqual(waits.slice(0, 9), Array(9).fill(FAST.pollIdleMs));
    assert.deepEqual(waits.slice(9, 12), Array(3).fill(FAST.pollIdleMaxMs));
    assert.equal(waits[12], FAST.pollIdleMs, 'back to the short wait after a job');
  });

  test('a 401 makes the worker read the token again and wait the longest wait', async () => {
    const { worker, log, forgotten } = await setup({ claims: [{ status: 401, body: { error: 'unauthenticated' } }] });
    const wait = await worker.turn(new AbortController().signal);
    assert.equal(wait, FAST.pollIdleMaxMs);
    assert.equal(forgotten(), 1);
    assert.ok(log.events().includes('token-refused'));
  });

  test('a 429 waits for Retry-After', async () => {
    const { worker } = await setup({ claims: [{ status: 429, headers: { 'Retry-After': '7' }, body: { error: 'rate-limited' } }] });
    assert.equal(await worker.turn(new AbortController().signal), 7_000);
  });

  test('5xx answers wait longer each time, up to the longest wait', async () => {
    const { worker } = await setup({ claims: [{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }] });
    const signal = new AbortController().signal;
    const waits = [];
    for (let i = 0; i < 4; i += 1) waits.push(await worker.turn(signal));
    assert.deepEqual(waits, [10, 20, 40, 40]);
  });

  test('a missing token takes no job and asks for the token again', async () => {
    const { site, worker, forgotten } = await setup({ token: null });
    assert.equal(await worker.turn(new AbortController().signal), FAST.pollIdleMaxMs);
    assert.equal(site.of('claim').length, 0);
    assert.equal(forgotten(), 1);
  });
});

describe('what the worker writes in its log', () => {
  test('never the token, the prompt or the answer, even through a real log file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agentic-worker-log-'));
    try {
      const path = join(dir, 'worker.log');
      const { site, worker } = await setup({ log: createLogger({ path }), claims: [claimAnswer({ heartbeatEveryMs: 20 })], model: { delayMs: 60 } });
      await runUntil(worker, () => site.of('result').length === 1);
      const text = readFileSync(path, 'utf8');
      assert.match(text, /job-claimed/);
      assert.match(text, /result-sent/);
      for (const secret of [FAKE_TOKEN, 'hcwaw_', SECRET_PROMPT, SECRET_OUTPUT, 'PROMPT-TEXT', 'OUTPUT-TEXT']) {
        assert.equal(text.includes(secret), false, `log holds ${secret.slice(0, 12)}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('small helpers', () => {
  test('reportedName keeps a plain model name and makes any other one plain', () => {
    assert.equal(reportedName('llama3.1:8b'), 'llama3.1:8b');
    assert.equal(reportedName('Example/Model-7B'), 'Example/Model-7B');
    assert.equal(reportedName('my model @home'), 'my-model--home');
    assert.equal(reportedName(''), 'unknown');
    assert.equal(reportedName('x'.repeat(150)).length, 100);
  });

  test('readClaim refuses an answer whose job id or lease is not the shape the site makes', () => {
    assert.ok(readClaim(claimAnswer().body));
    assert.equal(readClaim(claimAnswer({ id: '../../other' }).body), null);
    assert.equal(readClaim(claimAnswer({ leaseId: 'x' }).body), null);
    assert.equal(readClaim({ ...claimAnswer().body, lease: { leaseId: FAKE_LEASE_ID, leaseRemainingMs: -1 } }), null);
    assert.equal(readClaim(claimAnswer({ heartbeatEveryMs: 10_000_000 }).body).heartbeatEveryMs, 60_000);
  });
});
