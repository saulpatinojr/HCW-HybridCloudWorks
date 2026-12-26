import { describe, expect, it, vi } from 'vitest';
import { MAX_CHARACTERS, readAloud, readingRequests } from './elevenlabs-reading.js';

const VOICE = 'OwnVoice000000000001';
let n = 0;
function api(speech, account = {}) {
  return vi.fn(async (url, init) =>
    String(url).includes('/subscription')
      ? new Response(JSON.stringify({ character_count: 0, character_limit: 100_000, tier: 'creator', status: 'active', ...account }))
      : speech(JSON.parse(init.body), init)
  );
}
const calls = (fetchImpl) => fetchImpl.mock.calls.filter(([url]) => String(url).includes('/text-to-speech/'));
const read = (fetchImpl, over = {}) => {
  n += 1;
  return readAloud({ text: 'One.\n\nTwo.', voiceId: VOICE, model: 'eleven_v4', env: { ELEVENLABS_API_KEY: `r-${n}` }, fetchImpl, sleep: async () => {}, ...over });
};
const ok = (cost) => new Response(Buffer.from('mp3'), cost === undefined ? {} : { headers: { 'character-cost': String(cost) } });
const LONG = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}. ${'word '.repeat(60)}`.trim()).join('\n\n');

describe('readAloud', () => {
  it('cuts at paragraphs, loses no words and keeps every request inside the limit', () => {
    const parts = readingRequests(LONG);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('\n\n')).toBe(LONG);
    expect(parts.every((part) => part.length <= MAX_CHARACTERS)).toBe(true);
  });

  it('asks for the chosen voice and model, and joins the parts in order', async () => {
    let i = 0;
    const fetchImpl = api(() => new Response(`[${(i += 1)}]`, { headers: { 'character-cost': '10' } }));
    const onBilled = vi.fn(async () => {});
    const made = await read(fetchImpl, { text: LONG, onBilled });
    expect(made.audio.toString()).toBe(calls(fetchImpl).map((_, k) => `[${k + 1}]`).join(''));
    const [url, init] = calls(fetchImpl)[0];
    expect(url).toContain(`/${VOICE}?output_format=mp3_44100_64`);
    expect(JSON.parse(init.body).model_id).toBe('eleven_v4');
    expect(onBilled.mock.calls).toEqual([[{ billedCharacters: 10 * calls(fetchImpl).length, billedEstimated: false }]]);
  });

  it('sends nothing the plan cannot cover', async () => {
    const fetchImpl = api(() => ok(1), { character_count: 99_995 });
    await expect(read(fetchImpl)).rejects.toThrow(/this article needs/);
    expect(calls(fetchImpl)).toHaveLength(0);
  });

  it.each([
    ['a part that fails after one was paid for', () => { let k = 0; return () => ((k += 1) === 1 ? ok(300) : new Response('{}', { status: 400 })); }, 300],
    ['a download that breaks', () => () => { const r = ok(300); r.arrayBuffer = async () => { throw new Error('cut'); }; return r; }, 300],
  ])('tells what was billed after %s', async (_name, speech, billed) => {
    const onBilled = vi.fn(async () => {});
    await expect(read(api(speech()), { text: LONG, onBilled })).rejects.toThrow();
    expect(onBilled.mock.calls).toEqual([[{ billedCharacters: billed, billedEstimated: false }]]);
  });

  it('counts a request it cut off itself as an estimate', async () => {
    const controller = new AbortController();
    const onBilled = vi.fn(async () => {});
    const fetchImpl = api(async () => {
      controller.abort(new Error('time is up'));
      throw new Error('aborted');
    });
    await expect(read(fetchImpl, { signal: controller.signal, onBilled })).rejects.toThrow();
    expect(onBilled.mock.calls).toEqual([[{ billedCharacters: 10, billedEstimated: true }]]);
    expect(calls(fetchImpl)).toHaveLength(1);
  });
});
