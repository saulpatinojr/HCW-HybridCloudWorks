/**
 * The Setup tab's own routes. What must hold: the bot's token is in no
 * answer, log or audit row, whatever Telegram or the network says; Connect
 * gives Telegram the address and the secret the receiver checks; a switch
 * reaches the timer it names and no other; and nothing here lifts the
 * timers' master switch.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { expectedWebhookSecret, secretMatches } from '../telegram/bot.js';
import { HELLO, WEBHOOK_URL } from '../telegram/webhook.js';
import { SWITCHES, timerIsOn } from '../timers/timer-switches.js';
import { createSetupHandlers } from './handlers.js';

const TOKEN = '123456:not-a-real-token';
const here = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const TIMERS = JSON.parse(here('../../../function-inventory.json')).timer;
const SOURCES = ['../../functions/schedulers.js', '../../functions/bee-http.js'].map(here);
const NOW = new Date('2027-01-05T15:00:00.000Z');
const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '42', FEATURE_FLAG_SYNC_RSS_FEEDS: 'true' };

/** Telegram, as far as this uses it. `answers[method]` replaces one answer. */
function fakeTelegram() {
  const telegram = { url: '', calls: [], answers: {}, lastErrorDate: undefined };
  telegram.fetch = vi.fn(async (address, options) => {
    const method = String(address).split('/').at(-1);
    const body = JSON.parse(options.body);
    telegram.calls.push({ address: String(address), method, body });
    if (telegram.answers[method]) return telegram.answers[method](address);
    if (method === 'setWebhook') telegram.url = body.url;
    if (method === 'deleteWebhook') telegram.url = '';
    const result = method === 'getWebhookInfo' ? { url: telegram.url, last_error_date: telegram.lastErrorDate, last_error_message: `sent to ${TOKEN}` } : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  });
  return telegram;
}

let store;
let telegram;
let log;
const allow = { requireRole: vi.fn(async () => ({ user: { oid: 'owner' } })) };

const handlers = (over = {}) =>
  createSetupHandlers({ guard: allow, store, env, fetch: telegram.fetch, now: () => NOW, uuid: () => 'row', ...over });
const send = async (name, { body, params = {}, ...over } = {}) => {
  const text = JSON.stringify(body ?? {});
  const request = new Request('https://hcw.invalid/', { method: 'POST', body: text, headers: { 'content-type': 'application/json' } });
  const answer = await handlers(over)[name](Object.assign(request, { params }), log);
  return { status: answer.status, headers: answer.headers, body: JSON.parse(answer.body) };
};

beforeEach(() => {
  store = memoryStore();
  telegram = fakeTelegram();
  log = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  allow.requireRole.mockClear();
});

/** Everything that left this code, apart from what went to Telegram itself. */
const everythingSaid = (...answers) => JSON.stringify([answers, store.audit, [...store.docs], log.log.mock.calls, log.warn.mock.calls, log.error.mock.calls]);

describe('the Telegram bot', () => {
  it('is not connected after a new token, and is after Connect, which proves it with a message', async () => {
    const before = await send('readTelegram');
    expect(before.body.telegram).toEqual({ status: 'off', failedAt: null });
    const after = await send('actOnTelegram', { params: { action: 'connect' } });
    expect(after.body.telegram).toEqual({ status: 'connected', failedAt: null, told: true });
    const [set] = telegram.calls.filter(({ method }) => method === 'setWebhook');
    expect(set.body).toMatchObject({ url: WEBHOOK_URL, allowed_updates: ['message'] });
    // The receiver's own check accepts the secret that was registered.
    expect(secretMatches(set.body.secret_token, expectedWebhookSecret(env))).toBe(true);
    expect(telegram.calls.at(-1)).toMatchObject({ method: 'sendMessage', body: { chat_id: '42', text: HELLO } });
    expect(store.audit.map(({ action }) => action)).toEqual(['telegram_bot_connected']);
    expect(everythingSaid(before, after)).not.toContain('not-a-real-token');
    expect(everythingSaid(before, after)).not.toContain(set.body.secret_token);
    expect(after.headers['Cache-Control']).toBe('private, no-store');
  });

  it('says when the message did not go, which points at the chat id', async () => {
    telegram.answers.sendMessage = () => new Response('{"ok":false}', { status: 400 });
    const { body } = await send('actOnTelegram', { params: { action: 'connect' } });
    expect(body.telegram).toMatchObject({ status: 'connected', told: false });
  });

  it('says when it listens somewhere else, and when Telegram last failed to reach it', async () => {
    telegram.url = 'https://old.example/hook';
    expect((await send('readTelegram')).body.telegram.status).toBe('elsewhere');
    telegram.url = WEBHOOK_URL;
    telegram.lastErrorDate = NOW.getTime() / 1000;
    const { body } = await send('readTelegram');
    expect(body.telegram).toEqual({ status: 'connected', failedAt: NOW.toISOString() });
    expect(JSON.stringify(body)).not.toContain('not-a-real-token');
  });

  it('disconnects', async () => {
    telegram.url = WEBHOOK_URL;
    const { body } = await send('actOnTelegram', { params: { action: 'disconnect' } });
    expect(body.telegram.status).toBe('off');
    expect(telegram.url).toBe('');
  });

  it('asks nothing without a token, and says so', async () => {
    const bare = { env: { TELEGRAM_BOT_TOKEN: '@Microsoft.KeyVault(SecretUri=https://example.invalid/secrets/X)' } };
    expect((await send('readTelegram', bare)).body.telegram.status).toBe('no-token');
    expect(await send('actOnTelegram', { params: { action: 'connect' }, ...bare })).toMatchObject({ status: 409, body: { code: 'NO_TOKEN' } });
    expect(telegram.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a token Telegram does not know', () => new Response(`{"ok":false,"description":"${TOKEN}"}`, { status: 401 }), 409, 'TOKEN_REFUSED'],
    ['a failure at Telegram', () => new Response(`{"ok":false,"description":"${TOKEN}"}`, { status: 500 }), 502, 'TELEGRAM_FAILED'],
    ['an answer that is not JSON', () => new Response(TOKEN, { status: 200 }), 502, 'UNREACHABLE'],
    ['no answer', (address) => Promise.reject(new Error(`could not fetch ${address}`)), 502, 'UNREACHABLE'],
  ])('%s is said in our own words, never with the token', async (_name, reply, status, code) => {
    telegram.answers.setWebhook = reply;
    const answer = await send('actOnTelegram', { params: { action: 'connect' } });
    expect(answer).toMatchObject({ status, body: { ok: false, code } });
    expect(everythingSaid(answer)).not.toContain('not-a-real-token');
    expect(store.audit).toEqual([]);
  });

  it('knows no other step', async () => {
    expect((await send('actOnTelegram', { params: { action: 'toString' } })).status).toBe(404);
  });
});

describe('the switches', () => {
  const isOn = (flag, over = {}) => timerIsOn(flag, { store, env: { ...env, ...over }, log });
  const switched = (body, id) => body.switches.find((one) => one.id === id);

  it('start from the flags, and then follow the owner', async () => {
    const first = await send('readSwitches');
    expect(switched(first.body, 'SYNC_RSS_FEEDS')).toMatchObject({ on: true, changedAt: null });
    expect(switched(first.body, 'COLLECT_BEE_NOTES').on).toBe(false);
    const { body } = await send('changeSwitch', { body: { id: 'COLLECT_BEE_NOTES', on: true } });
    expect(switched(body, 'COLLECT_BEE_NOTES')).toMatchObject({ on: true, changedAt: NOW.toISOString() });
    await send('changeSwitch', { body: { id: 'SYNC_RSS_FEEDS', on: false } });
    expect(await isOn('COLLECT_BEE_NOTES')).toBe(true);
    expect(await isOn('SYNC_RSS_FEEDS')).toBe(false);
    expect(await isOn('FETCH_PODCAST_FEEDS')).toBe(false);
    expect(store.audit.map(({ action, details }) => [action, details.timer])).toEqual([
      ['timer_switched_on', 'COLLECT_BEE_NOTES'],
      ['timer_switched_off', 'SYNC_RSS_FEEDS'],
    ]);
  });

  it('never lift the master switch, and the page is told it is off', async () => {
    await send('changeSwitch', { body: { id: 'COLLECT_BEE_NOTES', on: true } });
    const held = { FEATURE_FLAG_SCHEDULERS: 'false' };
    expect(await isOn('COLLECT_BEE_NOTES', held)).toBe(false);
    expect((await send('readSwitches', { env: { ...env, ...held } })).body.held).toBe(true);
  });

  it('leave every other timer to its flag, without a read', async () => {
    store.readDoc.mockClear();
    expect(await isOn('PUBLISH_SCHEDULED_CONTENT')).toBe(false);
    expect(await isOn('PUBLISH_SCHEDULED_CONTENT', { FEATURE_FLAG_PUBLISH_SCHEDULED_CONTENT: 'true' })).toBe(true);
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('fall back on the flag when the choice cannot be read', async () => {
    store.fail('admin_config', 'timer_switches', 'readDoc', new Error('down'), 2);
    expect(await isOn('SYNC_RSS_FEEDS')).toBe(true);
    expect(await isOn('COLLECT_BEE_NOTES')).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it('keep both of two changes made at once', async () => {
    await send('changeSwitch', { body: { id: 'SYNC_RSS_FEEDS', on: false } });
    store.fail('admin_config', 'timer_switches', 'replaceDocIfMatch', Object.assign(new Error('raced'), { code: 412 }));
    const { body } = await send('changeSwitch', { body: { id: 'COLLECT_BEE_NOTES', on: true } });
    expect(switched(body, 'SYNC_RSS_FEEDS').on).toBe(false);
    expect(switched(body, 'COLLECT_BEE_NOTES').on).toBe(true);
    store.fail('admin_config', 'timer_switches', 'replaceDocIfMatch', Object.assign(new Error('raced'), { code: 412 }), 4);
    expect((await send('changeSwitch', { body: { id: 'COLLECT_BEE_NOTES', on: false } })).status).toBe(409);
  });

  it.each([[{ id: 'CLEANUP_REJECTED_CONTENT', on: true }], [{ id: 'SYNC_RSS_FEEDS', on: 'yes' }], [{}], [{ id: 'constructor', on: true }]])(
    'refuse %j',
    async (body) => {
      expect((await send('changeSwitch', { body })).status).toBe(400);
      expect(store.docs.size).toBe(0);
    }
  );

  it('each name a timer that exists, with the flag it asks for', () => {
    for (const { flag, timer } of SWITCHES) {
      expect(TIMERS).toContain(timer);
      const asks = SOURCES.some((source) => source.includes(`timer('${timer}', '${flag}'`) || (source.includes(`'${timer}'`) && source.includes(`'${flag}'`)));
      expect(asks, `${timer} asks for ${flag}`).toBe(true);
    }
  });

  it('include none that deletes, publishes or keeps the site running', () => {
    expect(SWITCHES.map(({ flag }) => flag).filter((flag) => /CLEANUP|PUBLISH|SWEEP|HEALTH|EXPORT|TOKEN/.test(flag))).toEqual([]);
  });
});

it('answers nothing to anyone but the owner', async () => {
  const guard = { requireRole: vi.fn(async () => ({ error: { status: 403, headers: {}, body: '{}' } })) };
  for (const name of ['readTelegram', 'actOnTelegram', 'readSwitches', 'changeSwitch']) {
    expect((await send(name, { guard, params: { action: 'connect' } })).status).toBe(403);
    expect(guard.requireRole).toHaveBeenLastCalledWith(expect.anything(), 'super_admin');
  }
  expect(telegram.fetch).not.toHaveBeenCalled();
});
