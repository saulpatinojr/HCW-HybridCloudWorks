/**
 * The writing guideline routes: who may do what, that a file changes by itself,
 * that nobody's edit is lost, and that the text goes to the page and nowhere else.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { AI_TASKS, isMediaTask } from '../ai/tasks.js';
import { createWritingGuidelineHandlers, readers } from './handlers.js';

const context = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
let store;
let guard;
let handlers;
beforeEach(() => {
  store = memoryStore();
  guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner', email: 'owner@example.com' } })) };
  handlers = createWritingGuidelineHandlers({ guard, store, now: () => new Date('2026-12-30T10:00:00.000Z'), uuid: () => 'u' });
});

const ask = async (name, { params = {}, body = null, query = {} } = {}) => {
  const { status, headers, body: answer } = await handlers[name]({ params, query: new URLSearchParams(query), json: async () => body }, context);
  if (status < 500) expect(headers['Cache-Control']).toBe('private, no-store');
  return { status, ...JSON.parse(answer) };
};
const change = (id, body) => ask('change', { params: { id }, body });
const fileOf = ({ files }, id) => files.find((file) => file.id === id);

describe('reading and changing the files', () => {
  it('starts with three files and none in use', async () => {
    const { files, readers: who } = await ask('list');
    expect(files.map(({ name, active, etag }) => [name, active, etag])).toEqual([
      ['voice.md', 0, null],
      ['tone.md', 0, null],
      ['content-guidelines.md', 0, null],
    ]);
    expect(who).toEqual(readers());
  });

  it('saves one file, leaves the others alone, and records who and which version but not the text', async () => {
    const saved = await change('voice', { action: 'save', text: '# Voice\n\nPrivate words.', basedOn: null });
    expect(fileOf(saved, 'voice')).toMatchObject({ active: 1, text: '# Voice\n\nPrivate words.\n', versions: [{ version: 1, savedBy: 'owner@example.com' }] });
    expect(fileOf(saved, 'tone').active).toBe(0);
    expect(store.audit).toEqual([expect.objectContaining({ action: 'writing_guideline_changed', resource: 'writing-guidelines:voice', details: { action: 'save', version: 1 } })]);
    expect(JSON.stringify(store.audit)).not.toContain('Private words');
  });

  it('gives back an earlier version\'s text, and uses it again', async () => {
    await change('tone', { action: 'save', text: '# First' });
    await change('tone', { action: 'save', text: '# Second' });
    expect(await ask('read', { params: { id: 'tone' }, query: { version: '1' } })).toMatchObject({ status: 200, name: 'tone.md', text: '# First\n' });
    expect(fileOf(await change('tone', { action: 'use', version: 1 }), 'tone').text).toBe('# First\n');
  });

  it('refuses a save made from an older page, or one that loses a race, and changes nothing', async () => {
    const { etag } = fileOf(await change('voice', { action: 'save', text: '# One' }), 'voice');
    await change('voice', { action: 'save', text: '# Two', basedOn: etag });
    expect(await change('voice', { action: 'save', text: '# Stale', basedOn: etag })).toMatchObject({ status: 409, code: 'GUIDELINE_CONFLICT' });
    store.fail('admin_config', 'writing_guideline_voice', 'replaceDocIfMatch', Object.assign(new Error('x'), { code: 412 }));
    expect((await change('voice', { action: 'save', text: '# Late' })).status).toBe(409);
    expect(fileOf(await ask('list'), 'voice').text).toBe('# Two\n');
  });

  it.each([
    ['voice', { action: 'save', text: 'no title' }, 422],
    ['voice', { action: 'erase' }, 400],
    ['voice', { action: 'toString' }, 400],
    ['voice', { action: 'use', version: 4 }, 404],
    ['toString', { action: 'stop' }, 404],
  ])('refuses %s %j', async (id, body, status) => {
    expect((await change(id, body)).status).toBe(status);
    expect(store.audit).toEqual([]);
  });

  it('does not say a change failed when only the page after it could not be read, and still records it', async () => {
    store.fail('admin_config', 'writing_guideline_tone', 'readDoc', new Error('x'));
    const answer = await change('voice', { action: 'save', text: '# Kept' });
    expect(answer.status).toBe(500);
    expect(answer.error).toMatch(/reload the page to see whether it was saved/);
    expect(store.audit).toHaveLength(1);
  });

  it('says a store fault without its words', async () => {
    store.fail('admin_config', 'writing_guideline_voice', 'readDoc', new Error('secret host name'));
    const answer = await ask('list');
    expect(answer.status).toBe(500);
    expect(JSON.stringify(answer)).not.toContain('secret host name');
  });
});

it('reading needs an editor and changing a publisher', async () => {
  guard.requireRole.mockResolvedValue({ error: { status: 403, headers: { 'Cache-Control': 'private, no-store' }, body: '{}' } });
  for (const [name, role] of [['list', 'editor'], ['read', 'editor'], ['change', 'publisher']]) {
    expect((await ask(name, { params: { id: 'voice' }, body: { action: 'stop' } })).status).toBe(403);
    expect(guard.requireRole).toHaveBeenLastCalledWith(expect.anything(), role);
  }
  expect(store.readDoc).not.toHaveBeenCalled();
});

it('the page lists every AI task that answers in words, from the registry the router reads', () => {
  const tasks = Object.keys(AI_TASKS).filter((id) => !isMediaTask(AI_TASKS[id]));
  expect(readers().map(({ id }) => id)).toEqual([...tasks, 'agentGuide']);
  for (const { id, reads, why } of readers()) if (!reads) expect(why, id).toBeTruthy();
});
