/**
 * What an agent key may do with the content calendar and publishing
 * (publishing.js, ADR 0050): only blog posts, only from In Review, Approved or
 * Forge ready, never a live page, the gates read before anything is written,
 * and the publish itself through the site's own pipeline with no bypass flag.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const gate = vi.hoisted(() => ({ quality: true, image: true }));
vi.mock('../cms/content-quality.js', () => ({
  buildContentQualityReport: () => ({
    ready: gate.quality,
    issues: gate.quality ? [] : ['Needs 650 words'],
    copiedSourceSigns: [],
  }),
  buildImageReadinessReport: () => ({
    ready: gate.image,
    issues: gate.image ? [] : ['Needs a cover image'],
    heroImageUrl: 'https://cdn.example.test/hero.png',
    promptSet: 'set-a',
    promptName: 'whiteboard',
  }),
}));

import {
  AGENT_PUBLISHABLE_STATUSES,
  CALENDAR_DAYS_DEFAULT,
  CALENDAR_DAYS_MAX,
  calendarDays,
  createAgentPublishing,
  publishAnswer,
  publishRefusal,
  WAITING_LIMIT,
  WENT_LIVE,
  NO_LONGER_BLOG,
  EDITED_AFTER_APPROVAL,
} from './publishing.js';
import { AuthoredError } from '../http/error-response.js';
import { createPublishHandlers } from '../cms/publish.js';

const NOW = new Date('2026-12-13T12:00:00.000Z');
const AUTH = { user: { preferred_username: 'claude (agent)', keyHint: 'hcwk_abcd' } };
// A key with the publish and calendar switches but not reading drafts.
const AUTH_NO_READ = { ...AUTH, record: { capabilities: { 'drafts.read': false } } };
const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
const parse = (res) => ({ status: res.status, body: JSON.parse(res.body) });

const post = (fields = {}) => ({
  id: 'p1',
  Title: 'Private Link, drawn on a whiteboard',
  type: 'blog',
  contentStatus: 'in_review',
  _etag: '"e1"',
  ...fields,
});

const request = ({ id = 'p1', body = {}, query = {} } = {}) => ({
  params: { id },
  query: new URLSearchParams(query),
  headers: { get: () => null },
  json: async () => body,
});

function setup(doc = post(), { publishResult = { slug: 'private-link', expectedPublicUrl: 'https://example.test/blog/private-link' } } = {}) {
  const store = {
    readDoc: vi.fn(async () => doc),
    patchDoc: vi.fn(async () => ({ _etag: '"e1"' })),
    queryDocs: vi.fn(async () => []),
  };
  const processPublish = vi.fn(async () => publishResult);
  const publishing = createAgentPublishing({ store, processPublish, now: () => NOW });
  return { store, processPublish, publishing };
}

beforeEach(() => {
  gate.quality = true;
  gate.image = true;
});

describe('which posts an agent may schedule or publish', () => {
  it('only In Review, Approved and Forge ready', () => {
    expect(AGENT_PUBLISHABLE_STATUSES).toEqual(['in_review', 'approved', 'forge_ready']);
  });

  it('refuses a missing post, a live page, an interview, and a draft with a hint to send it to review', () => {
    expect(publishRefusal('x', null).status).toBe(404);
    expect(parse(publishRefusal('p1', post({ Live: true }))).body.error).toMatch(/live/);
    // The older public flag and a published status count as live too (isPublicDocument).
    expect(parse(publishRefusal('p1', post({ Status: 'Live' }))).status).toBe(409);
    expect(parse(publishRefusal('p1', post({ contentStatus: 'published' }))).status).toBe(409);
    expect(publishRefusal('p1', post({ softDeletedAt: '2026-12-01T00:00:00.000Z' }))?.status).toBe(404);
    expect(parse(publishRefusal('p1', post({ type: 'interview', publishTarget: 'interview' }))).status).toBe(409);
    // An interview whose target says blog is still an interview (the pipeline's own test).
    expect(parse(publishRefusal('p1', post({ type: 'interview', publishTarget: 'blog' }))).status).toBe(409);
    const draft = parse(publishRefusal('p1', post({ contentStatus: 'drafting' })));
    expect(draft.status).toBe(409);
    expect(draft.body.error).toMatch(/Send it to review first/);
    expect(publishRefusal('p1', post())).toBeNull();
    expect(publishRefusal('p1', post({ contentStatus: 'approved' }))).toBeNull();
  });
});

describe('the readiness check', () => {
  it('answers both gate reports and writes nothing', async () => {
    gate.image = false;
    const { publishing, store } = setup();
    const res = parse(await publishing.readiness(request()));
    expect(res.status).toBe(200);
    expect(res.body.ready).toBe(false);
    expect(res.body.imageReadiness.issues).toEqual(['Needs a cover image']);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('leaves out the image URL and prompt names, saying only whether they are set', async () => {
    const { publishing } = setup();
    const { imageReadiness } = parse(await publishing.readiness(request())).body;
    expect(imageReadiness).not.toHaveProperty('heroImageUrl');
    expect(imageReadiness).not.toHaveProperty('promptSet');
    expect(imageReadiness).not.toHaveProperty('promptName');
    expect(imageReadiness).toMatchObject({ hasHeroImage: true, hasPromptName: true });
  });

  it('is never kept by a browser or a proxy', async () => {
    const { publishing } = setup();
    expect((await publishing.readiness(request())).headers['Cache-Control']).toBe('private, no-store');
    expect((await publishing.calendar(request())).headers['Cache-Control']).toBe('private, no-store');
  });

  it('answers 404 for a post that is not there or was deleted', async () => {
    expect((await setup(null).publishing.readiness(request())).status).toBe(404);
    const deleted = setup(post({ softDeletedAt: '2026-12-01T00:00:00.000Z' }));
    expect((await deleted.publishing.readiness(request())).status).toBe(404);
  });

  it('covers only posts an agent may act on: a draft or a post on its way, never live, never an interview', async () => {
    expect((await setup(post({ contentStatus: 'drafting' })).publishing.readiness(request())).status).toBe(200);
    for (const fields of [
      { Live: true },
      { Status: 'Live' },
      { contentStatus: 'published' },
      { type: 'interview', publishTarget: 'interview' },
      { contentStatus: 'inspected' },
    ]) {
      const { publishing } = setup(post(fields));
      expect((await publishing.readiness(request())).status).toBe(409);
    }
  });
});

describe('scheduling', () => {
  it('approves the post and sets the date through the schedule route, as the agent', async () => {
    const { publishing, store } = setup();
    const res = parse(await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-20T15:00:00.000Z' } }), context, AUTH));
    expect(res.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalledWith(
      'content',
      'p1',
      expect.objectContaining({
        contentStatus: 'approved',
        Live: false,
        scheduledPublishDate: '2026-12-20T15:00:00.000Z',
        updatedBy: expect.stringContaining('claude (agent)'),
      }),
      { ifMatch: '"e1"' },
    );
    // The route writes over the document the checks read, not a fresh read.
    expect(store.readDoc).toHaveBeenCalledTimes(1);
  });

  it('answers a conflict and approves nothing when the post changed after the checks read it', async () => {
    const { publishing, store, processPublish } = setup();
    store.patchDoc.mockRejectedValue(Object.assign(new Error('Precondition failed'), { code: 412 }));
    const scheduled = parse(await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-20T15:00:00.000Z' } }), context, AUTH));
    expect(scheduled.status).toBe(409);
    expect(scheduled.body.error).toMatch(/changed after the checks/);
    const published = parse(await publishing.publish(request(), context, AUTH));
    expect(published.status).toBe(409);
    expect(processPublish).not.toHaveBeenCalled();
  });

  it('refuses a post read without an etag, since the write could not be pinned to it', async () => {
    const { publishing, store } = setup(post({ _etag: undefined }));
    expect((await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-20T15:00:00.000Z' } }), context, AUTH)).status).toBe(409);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('refuses a post the gates would refuse, with the reports, and leaves its status alone', async () => {
    gate.quality = false;
    const { publishing, store } = setup();
    const res = parse(await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-20T15:00:00.000Z' } }), context, AUTH));
    expect(res.status).toBe(409);
    expect(res.body.contentQuality.issues).toEqual(['Needs 650 words']);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('refuses a date in the past and writes nothing', async () => {
    const { publishing, store } = setup();
    const res = await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-01T15:00:00.000Z' } }), context, AUTH);
    expect(res.status).toBe(400);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('refuses a draft and writes nothing', async () => {
    const { publishing, store } = setup(post({ contentStatus: 'drafting' }));
    const res = await publishing.schedule(request({ body: { scheduledPublishDate: '2026-12-20T15:00:00.000Z' } }), context, AUTH);
    expect(res.status).toBe(409);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('unschedules a blog post by clearing only its date', async () => {
    const { publishing, store } = setup(post({ contentStatus: 'approved', scheduledPublishDate: '2026-12-20T15:00:00.000Z' }));
    const res = await publishing.unschedule(request(), context, AUTH);
    expect(res.status).toBe(200);
    const [, , patch, options] = store.patchDoc.mock.calls[0];
    expect(patch.scheduledPublishDate).toBeNull();
    expect(patch).not.toHaveProperty('contentStatus');
    expect(options).toEqual({ ifMatch: '"e1"' });
  });

  it('answers a conflict rather than erase a date someone set after the read', async () => {
    const { publishing, store } = setup(post({ contentStatus: 'approved', scheduledPublishDate: '2026-12-20T15:00:00.000Z' }));
    store.patchDoc.mockRejectedValue(Object.assign(new Error('Precondition failed'), { code: 412 }));
    const res = parse(await publishing.unschedule(request(), context, AUTH));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed after the checks/);
  });

  it('answers a conflict when a post with no date was given one after the read, instead of claiming it is unscheduled', async () => {
    const { publishing, store } = setup(post({ contentStatus: 'approved' }));
    // The first read has no date; by the check after the route, someone dated it.
    store.readDoc
      .mockResolvedValueOnce(post({ contentStatus: 'approved' }))
      .mockResolvedValue(post({ contentStatus: 'approved', scheduledPublishDate: '2026-12-20T15:00:00.000Z', _etag: '"e2"' }));
    const res = parse(await publishing.unschedule(request(), context, AUTH));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed after the checks/);
  });

  it('answers an unschedule of an undated, unchanged post as done', async () => {
    const { publishing } = setup(post({ contentStatus: 'approved' }));
    expect((await publishing.unschedule(request(), context, AUTH)).status).toBe(200);
  });

  it('will not unschedule an interview', async () => {
    const { publishing, store } = setup(post({ type: 'interview', publishTarget: 'interview', scheduledPublishDate: '2026-12-20T15:00:00.000Z' }));
    expect((await publishing.unschedule(request(), context, AUTH)).status).toBe(409);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});

describe('publishing now', () => {
  it('approves the post, then runs the pipeline the timer runs, with no bypass flag', async () => {
    const { publishing, processPublish, store } = setup();
    const res = parse(await publishing.publish(request(), context, AUTH));
    expect(store.patchDoc).toHaveBeenCalledWith(
      'content',
      'p1',
      expect.objectContaining({ contentStatus: 'approved', scheduledPublishDate: null }),
      { ifMatch: '"e1"' },
    );
    expect(processPublish).toHaveBeenCalledWith(
      'p1',
      { user: AUTH.user, markLive: true, createSlugPageTrigger: true, addToCurated: true },
      { readDoc: expect.any(Function) },
    );
    const params = processPublish.mock.calls[0][1];
    expect(Object.keys(params).some((key) => /bypass|skip|force/i.test(key))).toBe(false);
    expect(res).toEqual({
      status: 200,
      body: { published: true, contentId: 'p1', slug: 'private-link', publicUrl: 'https://example.test/blog/private-link' },
    });
  });

  it('never reaches the pipeline for a post the gates would refuse', async () => {
    gate.image = false;
    const { publishing, processPublish, store } = setup();
    expect((await publishing.publish(request(), context, AUTH)).status).toBe(409);
    expect(processPublish).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('never reaches the pipeline for a live page', async () => {
    const { publishing, processPublish } = setup(post({ Live: true }));
    expect((await publishing.publish(request(), context, AUTH)).status).toBe(409);
    expect(processPublish).not.toHaveBeenCalled();
  });

  it("refuses on the pipeline's own read a post that went live after the approval", async () => {
    const { publishing, processPublish, store } = setup();
    await publishing.publish(request(), context, AUTH);
    const { readDoc } = processPublish.mock.calls[0][2];
    store.readDoc.mockResolvedValueOnce(post({ contentStatus: 'published', Live: true }));
    const thrown = await readDoc('content', 'p1', 'p1').catch((error) => error);
    expect(thrown).toBeInstanceOf(AuthoredError);
    expect(thrown.message).toBe(WENT_LIVE);
    // Its other reads, and the post while not live, pass through.
    store.readDoc.mockResolvedValueOnce({ id: 'slug-1' });
    expect(await readDoc('slugs', 'slug-1', 'slug-1')).toEqual({ id: 'slug-1' });
    store.readDoc.mockResolvedValueOnce(post({ contentStatus: 'approved' }));
    expect((await readDoc('content', 'p1', 'p1')).contentStatus).toBe('approved');
  });

  it("refuses on the pipeline's own read a post that stopped being a blog post or was deleted", async () => {
    const { publishing, processPublish, store } = setup();
    await publishing.publish(request(), context, AUTH);
    const { readDoc } = processPublish.mock.calls[0][2];
    for (const fields of [
      { type: 'interview' },
      { publishTarget: 'interview' },
      { softDeletedAt: '2026-12-13T12:00:00.000Z' },
    ]) {
      store.readDoc.mockResolvedValueOnce(post({ contentStatus: 'approved', ...fields }));
      expect((await readDoc('content', 'p1', 'p1').catch((error) => error)).message).toBe(NO_LONGER_BLOG);
    }
  });

  it("refuses on the pipeline's own read a post that was deleted outright after the approval", async () => {
    const { publishing, processPublish, store } = setup();
    await publishing.publish(request(), context, AUTH);
    const { readDoc } = processPublish.mock.calls[0][2];
    store.readDoc.mockResolvedValueOnce(null);
    const thrown = await readDoc('content', 'p1', 'p1').catch((error) => error);
    expect(thrown).toBeInstanceOf(AuthoredError);
    expect(thrown.message).toBe(NO_LONGER_BLOG);
    // Another missing document is the pipeline's own business.
    store.readDoc.mockResolvedValueOnce(null);
    expect(await readDoc('slugs', 'gone', 'gone')).toBeNull();
  });

  it('answers a post deleted mid-publish, through the real pipeline, as a conflict that was not approved', async () => {
    const { store, publishing } = (() => {
      const doc = post({ contentStatus: 'approved' });
      const s = { readDoc: vi.fn(async () => doc), patchDoc: vi.fn(async () => ({ _etag: '"e1"' })), queryDocs: vi.fn(async () => []), upsertDoc: vi.fn() };
      const processPublish = async (id, params, reads) => {
        s.readDoc.mockResolvedValue(null);
        return createPublishHandlers({ guard: {}, store: { ...s, readDoc: reads.readDoc }, now: () => NOW, log: { error() {} } })
          .processPublishContent(id, params);
      };
      return { store: s, publishing: createAgentPublishing({ store: s, processPublish, now: () => NOW }) };
    })();
    const res = parse(await publishing.publish(request(), context, AUTH));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(NO_LONGER_BLOG);
    expect(res.body).not.toHaveProperty('approved');
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it('refuses on the pipeline\'s own read a post someone edited after the approval', async () => {
    const { publishing, processPublish, store } = setup();
    await publishing.publish(request(), context, AUTH);
    const { readDoc } = processPublish.mock.calls[0][2];
    // The approval wrote version "e1"; an editor's save since then made "e2".
    store.readDoc.mockResolvedValueOnce(post({ contentStatus: 'approved', _etag: '"e2"' }));
    const thrown = await readDoc('content', 'p1', 'p1').catch((error) => error);
    expect(thrown).toBeInstanceOf(AuthoredError);
    expect(thrown.message).toBe(EDITED_AFTER_APPROVAL);
    // The approved version itself passes.
    store.readDoc.mockResolvedValueOnce(post({ contentStatus: 'approved' }));
    expect((await readDoc('content', 'p1', 'p1'))._etag).toBe('"e1"');
  });

  it('refuses to publish when the approval did not report the version it wrote', async () => {
    const { publishing, processPublish, store } = setup();
    store.patchDoc.mockResolvedValue({});
    await publishing.publish(request(), context, AUTH);
    const { readDoc } = processPublish.mock.calls[0][2];
    const thrown = await readDoc('content', 'p1', 'p1').catch((error) => error);
    expect(thrown.message).toBe(EDITED_AFTER_APPROVAL);
  });

  it('answers a post edited after the approval as a conflict that stays approved', () => {
    const res = parse(publishAnswer('p1', { error: EDITED_AFTER_APPROVAL }));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: EDITED_AFTER_APPROVAL, approved: true });
  });

  it('shows a key without drafts.read only which gate refused, never the report', () => {
    const result = {
      error: 'Content quality gate failed: banned phrase "deep dive"; too short',
      contentQuality: { ready: false, issues: ['banned phrase "deep dive"'], critique: { notes: 'x' } },
    };
    const hidden = parse(publishAnswer('p1', result, false));
    expect(hidden.status).toBe(409);
    expect(hidden.body.error).toBe('Content quality gate failed.');
    expect(hidden.body.contentQuality).toEqual({ ready: false });
    expect(JSON.stringify(hidden.body)).not.toMatch(/deep dive|critique/);
    expect(hidden.body.details).toMatch(/cannot read drafts/);
    // A key that can read drafts gets the report.
    expect(parse(publishAnswer('p1', result, true)).body.contentQuality.issues).toHaveLength(1);
  });

  it('refuses a not-ready post to a key without drafts.read without the report', async () => {
    gate.quality = false;
    const { publishing, store } = setup(post({ contentStatus: 'approved' }));
    const res = parse(await publishing.publish(request(), context, AUTH_NO_READ));
    expect(res.status).toBe(409);
    expect(res.body.contentQuality).toEqual({ ready: false });
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("passes on the real pipeline's gate refusal as a 409, never as a publish", async () => {
    // The checks before the approval pass; the pipeline's own image gate then fails.
    const doc = post({ contentStatus: 'approved' });
    const store = { readDoc: vi.fn(async () => doc), patchDoc: vi.fn(async () => ({ _etag: '"e1"' })), queryDocs: vi.fn(async () => []), upsertDoc: vi.fn() };
    const processPublish = async (id, params, reads) => {
      gate.image = false;
      return createPublishHandlers({ guard: {}, store: { ...store, readDoc: reads.readDoc }, now: () => NOW, log: { error() {} } })
        .processPublishContent(id, params);
    };
    const publishing = createAgentPublishing({ store, processPublish, now: () => NOW });
    const res = parse(await publishing.publish(request(), context, AUTH));
    expect(res.status).toBe(409);
    expect(res.body).not.toHaveProperty('published');
    expect(res.body.error).toMatch(/^Image readiness gate failed/);
    expect(res.body).toMatchObject({ approved: true, imageReadiness: { ready: false, hasHeroImage: true } });
    expect(res.body.imageReadiness).not.toHaveProperty('heroImageUrl');
  });

  it('answers a post that went live or changed as a conflict, without saying it was approved', () => {
    for (const error of [WENT_LIVE, NO_LONGER_BLOG]) {
      const res = parse(publishAnswer('p1', { error }));
      expect(res.status).toBe(409);
      expect(res.body).not.toHaveProperty('approved');
    }
  });

  it("leaves the image URL and prompt names out of a pipeline's refusal too", () => {
    const res = parse(
      publishAnswer('p1', {
        error: 'Image gate failed',
        imageReadiness: { ready: false, issues: ['x'], heroImageUrl: 'https://cdn.example.test/h.png', promptSet: 's', promptName: 'n' },
      }),
    );
    expect(res.body.imageReadiness).toEqual({ ready: false, issues: ['x'], hasHeroImage: true, hasPromptName: true });
  });

  it('passes on a pipeline refusal, saying the post was approved', () => {
    const res = parse(publishAnswer('p1', { error: 'Image gate failed', imageReadiness: { ready: false } }));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'Image gate failed', approved: true, imageReadiness: { ready: false, hasHeroImage: false } });
  });

  it('passes on a lost race as a conflict to read again', () => {
    expect(publishAnswer('p1', { skipped: true, reason: 'already published' }).status).toBe(409);
  });

  it('passes on a warning with a success', () => {
    expect(parse(publishAnswer('p1', { slug: 's', warning: 'Cover trigger queued late' })).body.warning).toBe('Cover trigger queued late');
  });
});

describe('the calendar', () => {
  it('reads a week back and sixty days ahead by default, bounded at one hundred and eighty', () => {
    expect(calendarDays(new URLSearchParams())).toBe(CALENDAR_DAYS_DEFAULT);
    expect(calendarDays(new URLSearchParams({ days: '0' }))).toBe(CALENDAR_DAYS_DEFAULT);
    expect(calendarDays(new URLSearchParams({ days: 'soon' }))).toBe(CALENDAR_DAYS_DEFAULT);
    expect(calendarDays(new URLSearchParams({ days: '14' }))).toBe(14);
    expect(calendarDays(new URLSearchParams({ days: '9999' }))).toBe(CALENDAR_DAYS_MAX);
  });

  it('answers the window, the scheduled and live posts, and the posts waiting for a date, in UTC', async () => {
    const { publishing, store } = setup();
    store.queryDocs.mockImplementation(async (_container, sql) =>
      sql.includes('ARRAY_CONTAINS(@statuses')
        ? [
            { id: 'w1', Title: 'Waiting', type: 'blog', contentStatus: 'approved', updatedAt: '2026-12-10T00:00:00.000Z' },
            // Restored after a delete: the field is null, and the post is listed.
            { id: 'r1', Title: 'Restored', type: 'blog', contentStatus: 'approved', softDeletedAt: null, updatedAt: '2026-12-11T00:00:00.000Z' },
            // Posts the schedule tool would refuse are left off the list.
            { id: 'i1', Title: 'An interview', type: 'interview', publishTarget: 'interview', contentStatus: 'approved' },
            { id: 'l1', Title: 'Old public flag', type: 'blog', Status: 'Live', contentStatus: 'approved' },
            { id: 'd1', Title: 'Deleted', type: 'blog', contentStatus: 'approved', softDeleteExpiresAt: '2027-01-01T00:00:00.000Z' },
          ]
        : [],
    );
    const res = parse(await publishing.calendar(request({ query: { days: '14' } })));
    expect(res.status).toBe(200);
    expect(res.body.from).toBe('2026-12-06T12:00:00.000Z');
    expect(res.body.to).toBe('2026-12-27T12:00:00.000Z');
    expect(res.body.timeZone).toBe('UTC');
    const waitingSql = store.queryDocs.mock.calls.map(([, sql]) => sql).find((sql) => sql.includes('@statuses'));
    // Null-safe: a post whose Live is null still counts as not live.
    expect(waitingSql).toContain('(NOT IS_BOOL(c.Live) OR c.Live = false)');
    // Null-safe: a restored post (softDeletedAt: null) still counts as not deleted.
    expect(waitingSql).toContain('(NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))');
    expect(waitingSql).toContain('(NOT IS_DEFINED(c.softDeleteExpiresAt) OR IS_NULL(c.softDeleteExpiresAt))');
    expect(res.body.waitingForADate).toEqual([
      { id: 'w1', title: 'Waiting', contentStatus: 'approved', updatedAt: '2026-12-10T00:00:00.000Z' },
      { id: 'r1', title: 'Restored', contentStatus: 'approved', updatedAt: '2026-12-11T00:00:00.000Z' },
    ]);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('says in the query what it can, sorts on a field every document has, and limits after the code\'s own test', async () => {
    const { publishing, store } = setup();
    const refused = Array.from({ length: 80 }, (_, i) => ({ id: `f${i}`, Title: 'A framework', type: 'framework', publishTarget: 'framework', contentStatus: 'approved' }));
    const eligible = Array.from({ length: 60 }, (_, i) => ({ id: `b${i}`, Title: `Post ${i}`, type: 'blog', contentStatus: 'approved' }));
    store.queryDocs.mockImplementation(async (_container, sql) => (sql.includes('@statuses') ? [...refused, ...eligible] : []));
    const res = parse(await publishing.calendar(request()));
    const sql = store.queryDocs.mock.calls.map(([, q]) => q).find((q) => q.includes('@statuses'));
    expect(sql).toContain("(NOT IS_STRING(c.Status) OR c.Status != 'Live')");
    expect(sql).toContain("(NOT IS_STRING(c.type) OR LOWER(c.type) != 'interview')");
    expect(sql).toContain("(NOT IS_STRING(c.publishTarget) OR LOWER(c.publishTarget) != 'interview')");
    expect(sql).toMatch(/ORDER BY c\._ts DESC$/);
    const top = Number(/SELECT TOP (\d+)/.exec(sql)[1]);
    expect(top).toBeGreaterThan(WAITING_LIMIT);
    expect(res.body.waitingForADate).toHaveLength(WAITING_LIMIT);
    expect(res.body.waitingForADate[0].id).toBe('b0');
    expect(res.body.waitingForADate.every((row) => row.id.startsWith('b'))).toBe(true);
  });
});
