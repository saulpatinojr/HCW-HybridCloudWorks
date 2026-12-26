/** The class-from-a-recording job: how it is registered, and what its worker logs. */
import { describe, it, expect, vi } from 'vitest';

const registered = {};
vi.mock('../lib/jobs.js', async (importOriginal) => ({
  ...(await importOriginal()),
  registerJobType: vi.fn((type, spec) => void (registered[type] = spec)),
}));
const generateRecordingClass = vi.fn();
vi.mock('../lib/listen-and-learn/recording-class.js', async (importOriginal) => ({
  ...(await importOriginal()),
  generateRecordingClass: (...args) => generateRecordingClass(...args),
}));
vi.mock('../lib/ai/router.js', async (importOriginal) => ({
  ...(await importOriginal()),
  modelForTask: vi.fn(async () => ({ model: 'eleven_v3' })),
}));

const { runRecordingClass } = await import('./listen-and-learn-jobs.js');
const payload = { platform: 'azure', examCode: 'AZ-104', storedRecordingId: 'rec-private-1' };

describe('generate-class-from-recording', () => {
  it('is an editor’s job with a small payload', () => {
    expect(registered['generate-class-from-recording']).toMatchObject({ role: 'editor', maxPayloadBytes: 2048, worker: runRecordingClass });
  });

  it('passes the run its model and actor, and logs counts only', async () => {
    const context = { log: vi.fn() };
    generateRecordingClass.mockResolvedValueOnce({ audioError: null, attributionLeaks: 2, costUsd: 0.4 });
    await runRecordingClass(payload, { context, job: { requestedBy: { oid: 'oid' } } });
    expect(generateRecordingClass.mock.calls[0][0]).toMatchObject({ payload, ttsModel: 'eleven_v3', actorId: 'oid' });
    generateRecordingClass.mockResolvedValueOnce({ alreadyMade: true });
    await runRecordingClass(payload, { context });
    const lines = context.log.mock.calls.flat();
    expect(lines[0]).toMatch(/drafted, 2 speaker label\(s\) to review, \$0\.4 spent/);
    expect(lines[1]).toMatch(/already there/);
    expect(lines.join()).not.toMatch(/rec-private|AZ-104/);
  });

  it('refuses a bad payload and a stopped job', async () => {
    await expect(runRecordingClass({ platform: 'azure' })).rejects.toThrow(/examCode is required/);
    await expect(runRecordingClass(payload, { signal: AbortSignal.abort(new Error('stopped')) })).rejects.toThrow('stopped');
  });
});
