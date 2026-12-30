/**
 * The Bee timer's switches (ADR 0058): it reads Bee only when Second Brain is
 * on, the timers' master switch and its own flag are on, and the token is set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const timers = new Map();
vi.mock('@azure/functions', () => ({ app: { http: () => {}, timer: (name, options) => timers.set(name, options) } }));
// The owner's switch (timers/timer-switches.js): nothing chosen, so the flag decides.
const readDoc = vi.fn(async () => null);
vi.mock('../lib/cosmos-client.js', async (original) => ({ ...(await original()), readDoc: (...args) => readDoc(...args) }));
const collectVoiceNotes = vi.fn();
vi.mock('../lib/bee/collector.js', async (original) => ({ ...(await original()), collectVoiceNotes: (...args) => collectVoiceNotes(...args) }));
await import('./bee-http.js');

const ON = {
  BRAIN_ENABLED: 'true',
  BRAIN_OWNER_OID: 'owner',
  BRAIN_OWNER_TENANT_ID: 'tenant',
  FEATURE_FLAG_SCHEDULERS: 'true',
  FEATURE_FLAG_COLLECT_BEE_NOTES: 'true',
  BEE_API_TOKEN: 'not-a-real-token',
};
const context = { log: vi.fn(), warn: vi.fn() };
const fire = async (changes = {}) => {
  for (const [name, value] of Object.entries({ ...ON, ...changes })) vi.stubEnv(name, value);
  await timers.get('collectBeeNotes').handler({}, context);
};
beforeEach(() => {
  vi.clearAllMocks();
  collectVoiceNotes.mockResolvedValue({ ran: true });
});
afterEach(() => vi.unstubAllEnvs());

describe('collectBeeNotes', () => {
  it('runs every 30 minutes, never at start-up, with a way to tell the owner', async () => {
    expect(timers.get('collectBeeNotes')).toMatchObject({ schedule: '0 */30 * * * *', runOnStartup: false });
    await fire();
    expect(collectVoiceNotes).toHaveBeenCalledTimes(1);
    expect(collectVoiceNotes.mock.calls[0][0].notify).toBeTypeOf('function');
    expect(context.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['Second Brain is off', { BRAIN_ENABLED: 'false' }],
    ['no owner is set', { BRAIN_OWNER_OID: '' }],
    ['the master switch is off', { FEATURE_FLAG_SCHEDULERS: 'false' }],
    ['its own flag is off', { FEATURE_FLAG_COLLECT_BEE_NOTES: 'false' }],
    ['the token is an unseeded reference', { BEE_API_TOKEN: '@Microsoft.KeyVault(SecretUri=https://example.invalid/secrets/X)' }],
  ])('asks Bee nothing while %s', async (_name, changes) => {
    await fire(changes);
    expect(collectVoiceNotes).not.toHaveBeenCalled();
  });

  it('follows the switch in Admin in place of the flag, and never past the master switch', async () => {
    const choose = (on) => readDoc.mockResolvedValue({ id: 'timer_switches', switches: { COLLECT_BEE_NOTES: { on } } });
    choose(false);
    await fire();
    expect(collectVoiceNotes).not.toHaveBeenCalled();
    choose(true);
    await fire({ FEATURE_FLAG_SCHEDULERS: 'false' });
    expect(collectVoiceNotes).not.toHaveBeenCalled();
    await fire({ FEATURE_FLAG_SCHEDULERS: 'true', FEATURE_FLAG_COLLECT_BEE_NOTES: 'false' });
    expect(collectVoiceNotes).toHaveBeenCalledTimes(1);
    readDoc.mockResolvedValue(null);
  });

  it('logs a run that did not finish by its code', async () => {
    collectVoiceNotes.mockResolvedValue({ ran: false, reason: 'BEE_HTTP_500' });
    await fire();
    expect(context.warn).toHaveBeenCalledWith('[collectBeeNotes] did not finish: BEE_HTTP_500');
  });
});
