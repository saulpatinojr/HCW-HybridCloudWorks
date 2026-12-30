import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
const { NOT_DEPLOYED, isUnconfirmed, readVault, readVaultNote, saveVaultNote } =
  await import('./agentVault');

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

describe('saveVaultNote', () => {
  it('tells a save nobody answered from one that was refused', async () => {
    const outcome = async (error) => {
      sendJSON.mockRejectedValueOnce(error);
      return saveVaultNote({}).catch((caught) => caught);
    };
    for (const error of [new Error('x timed out after 95s (y).'), new TypeError('Failed')]) {
      const caught = await outcome(error);
      expect(isUnconfirmed(caught)).toBe(true);
      expect(caught.message).not.toMatch(/timed out after/);
    }
    expect(isUnconfirmed(await outcome(failure(409, 'CONFLICT')))).toBe(false);
  });
});

describe('readVaultNote', () => {
  it('asks for a note by its whole path, encoded', async () => {
    getJSON.mockResolvedValueOnce({ ok: true, note: { path: 'A & B/C?.md' } });
    await readVaultNote('A & B/C?.md');
    expect(getJSON).toHaveBeenCalledWith('cms/agent-notes/note?path=A%20%26%20B%2FC%3F.md');
  });
});
