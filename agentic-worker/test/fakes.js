/**
 * Fakes for the tests: a fake site and a fake local model, each a real HTTP server
 * on 127.0.0.1 with a free port, so the worker's own fetch code is what runs.
 *
 * Not part of the worker: nothing but the *.test.js files imports this module.
 */
import { createServer } from 'node:http';

/** A made-up worker token of the right shape. */
export const FAKE_TOKEN = `hcwaw_${'A1b2C3d4E5'.repeat(4)}xyz`;
export const FAKE_JOB_ID = `aj-socialCaption-${'0'.repeat(31)}1`;
export const FAKE_LEASE_ID = '00000000-0000-0000-0000-00000000000a';
export const SECRET_PROMPT = 'PROMPT-TEXT-THAT-MUST-NOT-BE-LOGGED example article';
export const SECRET_OUTPUT = 'OUTPUT-TEXT-THAT-MUST-NOT-BE-LOGGED a caption';

/** A claim answer for one job. */
export function claimAnswer({ id = FAKE_JOB_ID, leaseId = FAKE_LEASE_ID, leaseRemainingMs = 300_000, heartbeatEveryMs = 60_000, contractVersion = 1, request } = {}) {
  return {
    status: 200,
    body: {
      job: {
        id,
        contractVersion,
        task: 'socialCaption',
        request: request ?? {
          messages: [{ role: 'user', content: SECRET_PROMPT }],
          maxTokens: 400,
          temperature: 0.7,
          responseFormat: 'text',
        },
      },
      lease: { leaseId, leaseUntil: '2026-12-21T08:05:00Z', leaseRemainingMs },
      heartbeatEveryMs,
    },
  };
}

async function listen(handler) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    const answer = (await handler({ method: req.method, url: req.url, headers: req.headers, body, req })) || { status: 500 };
    if (res.destroyed) return;
    res.writeHead(answer.status, { 'Content-Type': 'application/json', ...(answer.headers || {}) });
    res.end(answer.body === undefined ? '' : JSON.stringify(answer.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

/**
 * A fake site. `routes` maps 'claim', 'heartbeat', 'result', 'release' to a
 * function `(call, calls) => answer`; a route without one answers 204 for a claim
 * and 200 otherwise. Every call is recorded in `calls`.
 */
export async function fakeSite(routes = {}) {
  const calls = [];
  const server = await listen(async ({ url, headers, body }) => {
    const match = url.match(/^\/api\/agentic\/v1\/(claim|jobs\/([^/]+)\/(heartbeat|result|release))$/);
    if (!match) return { status: 404, body: { error: 'not-found' } };
    const route = match[1] === 'claim' ? 'claim' : match[3];
    const call = { route, jobId: match[2] ?? null, body, authorization: headers.authorization, at: Date.now() };
    calls.push(call);
    const handler = routes[route];
    if (handler) return handler(call, calls);
    if (route === 'claim') return { status: 204 };
    if (route === 'heartbeat') return { status: 200, body: { leaseUntil: '2026-12-21T08:06:00Z', leaseRemainingMs: 300_000 } };
    if (route === 'result') return { status: 200, body: { status: 'succeeded', draft: { kind: 'social_posts', id: 'example' } } };
    return { status: 200, body: { status: 'queued' } };
  });
  return { ...server, siteUrl: `${server.url}/api`, calls, of: (route) => calls.filter((c) => c.route === route) };
}

/**
 * A fake OpenAI-compatible model server. `complete(call)` answers a chat request
 * (default: the SECRET_OUTPUT text after `delayMs`). Records every request.
 */
export async function fakeModel({ complete, delayMs = 0, models = ['example-local-model'] } = {}) {
  const calls = [];
  const aborted = [];
  const server = await listen(async ({ method, url, headers, body, req }) => {
    calls.push({ method, url, headers, body });
    if (method === 'GET' && url === '/v1/models') return { status: 200, body: { data: models.map((id) => ({ id })) } };
    if (method === 'POST' && url === '/v1/chat/completions') {
      const closed = new Promise((resolve) => req.socket.once('close', () => resolve('closed')));
      if (delayMs) {
        const outcome = await Promise.race([new Promise((r) => setTimeout(r, delayMs).unref()), closed]);
        if (outcome === 'closed') {
          aborted.push(body);
          return null;
        }
      }
      if (complete) return complete({ body, headers });
      return {
        status: 200,
        body: { choices: [{ message: { role: 'assistant', content: SECRET_OUTPUT } }], usage: { prompt_tokens: 12, completion_tokens: 5 } },
      };
    }
    return { status: 404, body: {} };
  });
  return { ...server, modelUrl: `${server.url}/v1`, calls, aborted, chats: () => calls.filter((c) => c.url === '/v1/chat/completions') };
}

/** A logger that keeps its lines (as written) in memory. */
export function memoryLogger() {
  const lines = [];
  const entries = [];
  const write = (level) => (event, fields = {}) => {
    entries.push({ level, event, fields });
    lines.push(`${level} ${event} ${JSON.stringify(fields)}`);
  };
  return { info: write('info'), warn: write('warn'), error: write('error'), lines, entries, events: () => entries.map((e) => e.event) };
}

/** Wait until `check()` is true, polling every 5 ms, or fail after `ms`. */
export async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('waitFor: timed out');
}
