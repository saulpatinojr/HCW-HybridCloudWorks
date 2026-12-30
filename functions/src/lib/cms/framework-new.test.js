/**
 * "New framework" on the admin Frameworks page, as the server sees it.
 *
 * `__fixtures__/framework-new-create.json` is the exact record that button
 * sends; the website's own test
 * (frontend/src/components/admin/framework-board/NewFrameworkButton.test.jsx)
 * fails if the button stops sending it. Here that record goes through the
 * create route as an editor sends it: it must be stored as a draft
 * framework with nothing left out, and a second try with the same title
 * must be answered with the first record, not a second one.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createContentCreateHandler } from './content-create.js';
import { serverFieldsSentIn } from './content-create-fields.js';
import { frameworkFieldProblem } from './framework-fields.js';

const newFramework = JSON.parse(
  readFileSync(new URL('./__fixtures__/framework-new-create.json', import.meta.url), 'utf8')
);

const context = { log: vi.fn(), error: vi.fn() };
const editorGuard = {
  requireRole: vi.fn(async () => ({
    user: { oid: 'oid-1', preferred_username: 'editor@example.com' },
    role: 'editor',
    error: null,
  })),
};
const request = (data) => ({ method: 'POST', json: async () => ({ data }) });
const fixed = { now: () => new Date('2026-12-30T12:00:00.000Z'), uuid: () => 'new-framework-id' };

const handlerWith = (store) =>
  createContentCreateHandler({ guard: editorGuard, store, env: {}, ...fixed });

describe('the record the New framework button sends', () => {
  it('is created as a draft framework under the chosen provider, with nothing left out', async () => {
    const store = { queryDocs: vi.fn(async () => []), upsertDoc: vi.fn(async (_c, doc) => doc) };
    const res = await handlerWith(store)(request(newFramework), context);

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ success: true, contentId: 'new-framework-id' });
    const written = store.upsertDoc.mock.calls.filter(([container]) => container === 'content');
    expect(written).toHaveLength(1);
    const [, doc] = written[0];
    expect(doc).toMatchObject({
      id: 'new-framework-id',
      type: 'framework',
      publishTarget: 'framework',
      contentStatus: 'draft',
      title: 'Example Readiness Framework',
      Title: 'Example Readiness Framework',
      cloudProvider: 'Azure',
      'Cloud Provider': 'Azure',
      structure: 'lifecycle',
      storageCollection: 'content',
    });
    // Not live and not published: a draft waits for review like any other.
    expect(doc.Live).toBeUndefined();
  });

  // Every field the button sends is on the list of writable fields
  // (content-writable-fields.js), so the create writes the piece and no
  // "field outside the list" row.
  it('reports nothing as outside the writable list', async () => {
    const store = { queryDocs: vi.fn(async () => []), upsertDoc: vi.fn(async (_c, doc) => doc) };
    await handlerWith(store)(request(newFramework), context);
    expect(store.upsertDoc).toHaveBeenCalledTimes(1);
    expect(store.upsertDoc.mock.calls[0][0]).toBe('content');
  });

  it('is refused, with nothing read or written, when its structure is not one the site knows', async () => {
    for (const structure of ['matrix', 'Pillars', '', 7]) {
      const store = { queryDocs: vi.fn(async () => []), upsertDoc: vi.fn() };
      const res = await handlerWith(store)(request({ ...newFramework, structure }), context);
      expect(res.status, String(structure)).toBe(400);
      expect(JSON.parse(res.body)).toEqual({
        success: false,
        error: 'structure must be one of: pillars, lifecycle, domains, layers, perspectives, maturity',
      });
      expect(store.queryDocs).not.toHaveBeenCalled();
      expect(store.upsertDoc).not.toHaveBeenCalled();
    }
  });

  it('leaves `structure` alone on a piece that is not a framework', async () => {
    const store = { queryDocs: vi.fn(async () => []), upsertDoc: vi.fn(async (_c, doc) => doc) };
    const res = await handlerWith(store)(
      request({ type: 'blog', Title: 'Example article with a long title', structure: 'matrix' }),
      context
    );
    expect(res.status).toBe(200);
  });

  it('names no field the server sets itself, so the create drops nothing from it', () => {
    expect(serverFieldsSentIn(newFramework)).toEqual([]);
  });

  it('holds a structure the save’s own check accepts', () => {
    expect(frameworkFieldProblem(newFramework)).toBe('');
  });

  it('is not held to the publish check: a draft may start with a title alone', async () => {
    const store = { queryDocs: vi.fn(async () => []), upsertDoc: vi.fn(async (_c, doc) => doc) };
    const { structure: _structure, ...titleAndProvider } = newFramework;
    const res = await handlerWith(store)(request(titleAndProvider), context);
    expect(res.status).toBe(200);
    expect(store.upsertDoc).toHaveBeenCalledTimes(1);
    expect(store.upsertDoc.mock.calls[0][1]).not.toHaveProperty('structure');
  });

  it('is answered with the first record when a piece with that title is already there', async () => {
    // The duplicate check's title stage finds the record made a moment ago.
    const store = {
      queryDocs: vi.fn(async (_container, query) =>
        String(query).includes('normalizedTitle')
          ? [{ id: 'first-framework-id', 'Created At': '2026-12-30T11:59:00.000Z' }]
          : []
      ),
      upsertDoc: vi.fn(),
    };
    const res = await handlerWith(store)(request(newFramework), context);
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toMatchObject({
      success: false,
      existingId: 'first-framework-id',
    });
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});
