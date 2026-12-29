import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args), sendJSON: vi.fn() }));
const { NOT_DEPLOYED, readVault, readVaultNote } = await import('./agentVault');

beforeEach(() => getJSON.mockReset());

const failure = (status, code) => Object.assign(new Error('x'), { status, code });

describe('readVault', () => {
  it('tells a server without the route from one that refused', async () => {
    getJSON.mockRejectedValueOnce(failure(404));
    await expect(readVault()).rejects.toMatchObject({ code: NOT_DEPLOYED });
    getJSON.mockRejectedValueOnce(failure(503, 'AGENT_NOTES_NOT_CONFIGURED'));
    await expect(readVault()).rejects.toMatchObject({ code: 'AGENT_NOTES_NOT_CONFIGURED' });
  });
});

describe('readVaultNote', () => {
  it('asks for a note by its whole path, encoded', async () => {
    getJSON.mockResolvedValueOnce({ ok: true, note: { path: 'A & B/C?.md' } });
    await readVaultNote('A & B/C?.md');
    expect(getJSON).toHaveBeenCalledWith('cms/agent-notes/note?path=A%20%26%20B%2FC%3F.md');
  });
});
