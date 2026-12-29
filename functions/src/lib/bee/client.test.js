import { describe, it, expect, vi } from 'vitest';
import { createBeeClient, readToken, timeOf, transcriptOf } from './client.js';

const clientAnswering = (status, body) =>
  createBeeClient({
    token: 'not-a-real-token',
    fetchImpl: vi.fn(async () => ({
      ok: status < 300,
      status,
      headers: { get: () => null },
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    })),
    resolve: async () => ({ address: '93.184.216.34' }),
    dispatcherFor: () => null,
  });

describe('what is taken from Bee', () => {
  it('reads a voice note in either shape Bee may answer with', async () => {
    const note = { id: 'note-1', text: ' Try the new pipeline. ', state: 'READY', created_at: 1798000000000, updated_at: 1798000060000 };
    const expected = {
      id: 'note-1',
      text: 'Try the new pipeline.',
      ready: true,
      recordedAt: '2026-12-23T04:26:40.000Z',
      updatedAt: '2026-12-23T04:27:40.000Z',
    };
    expect(await clientAnswering(200, note).voiceNote('note-1')).toEqual(expected);
    expect(await clientAnswering(200, { journal: note, timezone: 'UTC' }).voiceNote('note-1')).toEqual(expected);
  });

  it('leaves a conversation’s place, links and speakers’ names behind', async () => {
    const raw = {
      id: 7,
      start_time: 1798000000000,
      end_time: 1798000600000,
      summary: 'Two people compared pipelines.',
      short_summary: 'Pipelines',
      state: 'COMPLETED',
      primary_location: { address: '1 Example Street', latitude: 1.5, longitude: 2.5 },
      suggested_links: [{ url: 'https://example.com' }],
      transcriptions: [
        { realtime: true, utterances: [{ speaker: 'Live', text: 'rough copy', spoken_at: 1 }] },
        {
          realtime: false,
          utterances: [
            { speaker: 'Alex Example', text: 'And the second.', spoken_at: 2 },
            { speaker: '0', text: 'First thing.', spoken_at: 1 },
            { speaker: '0', text: '  ', spoken_at: 3 },
            { speaker: '0', text: 'Third.', spoken_at: 4 },
          ],
        },
      ],
    };
    const found = await clientAnswering(200, { conversation: raw }).conversation('7');
    expect(found).toEqual({
      id: '7',
      startedAt: '2026-12-23T04:26:40.000Z',
      endedAt: '2026-12-23T04:36:40.000Z',
      summary: 'Two people compared pipelines.',
      shortSummary: 'Pipelines',
      transcript: [
        { speaker: 'Speaker 1', text: 'First thing.' },
        { speaker: 'Speaker 2', text: 'And the second.' },
        { speaker: 'Speaker 1', text: 'Third.' },
      ],
    });
    expect(JSON.stringify(found)).not.toMatch(/Example Street|Alex|1\.5/);
  });

  it('copes with a conversation that has no transcript, and times in seconds', () => {
    expect(transcriptOf({})).toEqual([]);
    expect(transcriptOf({ transcriptions: [{ realtime: true }] })).toEqual([]);
    expect(timeOf(1798000000)).toBe('2026-12-23T04:26:40.000Z');
    expect(timeOf(null)).toBe(null);
  });
});

describe('when Bee refuses', () => {
  it.each([
    [401, /did not accept the token.*HTTP 401/, 'BEE_HTTP_401'],
    [429, /limiting how often/, 'BEE_HTTP_429'],
    [500, /failed on its side/, 'BEE_HTTP_500'],
  ])('says %s in this site’s own words', async (status, sentence, code) => {
    const failed = clientAnswering(status, { error: 'the words of the vendor' }).voiceNotes();
    await expect(failed).rejects.toMatchObject({ code, message: expect.stringMatching(sentence) });
    await expect(failed).rejects.not.toMatchObject({ message: expect.stringContaining('vendor') });
  });

  it('knows a saved place that Bee has forgotten from any other bad request', async () => {
    await expect(clientAnswering(400, { error: 'cursor_too_old' }).changes('x')).rejects.toMatchObject({ code: 'BEE_CURSOR' });
    await expect(clientAnswering(400, { error: 'invalid_cursor' }).changes('x')).rejects.toMatchObject({ code: 'BEE_CURSOR' });
    await expect(clientAnswering(400, 'not json').changes('x')).rejects.toMatchObject({ code: 'BEE_HTTP_400' });
  });

  it('calls an answer that is not the expected one unreadable', async () => {
    await expect(clientAnswering(200, '<html>').voiceNotes()).rejects.toMatchObject({ code: 'BEE_UNREADABLE' });
    await expect(clientAnswering(200, {}).conversations()).rejects.toMatchObject({ code: 'BEE_UNREADABLE' });
    await expect(clientAnswering(200, { hello: 1 }).voiceNote('a')).rejects.toMatchObject({ code: 'BEE_UNREADABLE' });
  });

  it('reads no token from an unseeded Key Vault reference', () => {
    expect(readToken({ BEE_API_TOKEN: '@Microsoft.KeyVault(SecretUri=https://example.invalid/secrets/BEE-API-TOKEN)' })).toBe('');
    expect(readToken({ BEE_API_TOKEN: ' value ' })).toBe('value');
  });
});
