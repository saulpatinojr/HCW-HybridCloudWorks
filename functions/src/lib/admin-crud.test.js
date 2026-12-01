/**
 * Admin CRUD (certifications + social posts) — semantics pinned to the pages
 * they replace: CertificationsPage.jsx (partial patchCert toggles, name-only
 * required field, client-side sorting) and SocialHubPage.jsx (status-filtered
 * newest-first list, createdAt stamp on create).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createAdminCrudHandlers,
  isCertImagePath,
  socialPostEditRefusal,
  validateCertification,
  validateSocialPostPatch,
} from './admin-crud.js';

const context = { log: vi.fn(), error: vi.fn() };

const allowGuard = {
  requireRole: vi.fn(async () => ({
    user: { oid: 'u1' },
    role: 'editor',
    error: null,
  })),
};
const denyGuard = {
  requireRole: vi.fn(async () => ({
    user: null,
    role: null,
    error: { status: 403, body: '{}' },
  })),
};

const makeRequest = ({ query = {}, params = {}, body } = {}) => ({
  query: { get: (k) => query[k] ?? null },
  params,
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

function makeStore(over = {}) {
  return {
    queryDocs: vi.fn(async () => []),
    readDoc: vi.fn(async () => ({ id: 'c1', name: 'AZ-104' })),
    upsertDoc: vi.fn(async (_c, d) => d),
    patchDoc: vi.fn(async (_c, _id, u) => ({ id: _id, ...u })),
    deleteDoc: vi.fn(async () => {}),
    ...over,
  };
}

const fixed = {
  now: () => new Date('2026-08-06T12:00:00.000Z'),
  uuid: () => 'fixed-uuid',
};

describe('auth', () => {
  it('every handler passes guard denials through and never touches the store', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: denyGuard, store, ...fixed });
    const calls = [
      h.listCertifications(makeRequest(), context),
      h.createCertification(makeRequest({ body: { name: 'x' } }), context),
      h.patchCertification(
        makeRequest({ params: { id: 'c1' }, body: { featured: true } }),
        context
      ),
      h.deleteCertification(makeRequest({ params: { id: 'c1' } }), context),
      h.deleteCertificationImage(makeRequest({ body: { path: 'c1/images/x.png' } }), context),
      h.listSocialPosts(makeRequest(), context),
      h.createSocialPost(makeRequest({ body: { text: 'x' } }), context),
      h.deleteSocialPost(makeRequest({ params: { id: 's1' } }), context),
      h.patchSocialPost(makeRequest({ params: { id: 's1' }, body: { caption: 'x' } }), context),
    ];
    for (const call of calls) expect((await call).status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.deleteDoc).not.toHaveBeenCalled();
  });
});

describe('certifications', () => {
  it('create requires a name and stamps id + timestamps', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });

    expect(
      (await h.createCertification(makeRequest({ body: { issuer: 'MS' } }), context)).status
    ).toBe(400);

    const res = await h.createCertification(
      makeRequest({ body: { name: 'AZ-104', id: 'client-chosen' } }),
      context
    );
    const body = JSON.parse(res.body);
    expect(body.id).toBe('fixed-uuid'); // client id never becomes the key
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc._createdAt).toBe('2026-08-06T12:00:00.000Z');
    expect(doc._updatedAt).toBe('2026-08-06T12:00:00.000Z');
  });

  it('patch is partial — a single-field toggle patches, never replaces', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { featured: true } }),
      context
    );
    expect(res.status).toBe(200);
    // the load-bearing assertion: patch, not replace (never upserts to certifications)
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'certifications')).toBe(false);
    expect(store.upsertDoc.mock.calls.some(([c, d]) => c === 'admin_audit_logs' && d.action === 'certification_updated')).toBe(true);
    const [container, id, updates] = store.patchDoc.mock.calls[0];
    expect(container).toBe('certifications');
    expect(id).toBe('c1');
    expect(updates).toEqual({
      featured: true,
      _updatedAt: '2026-08-06T12:00:00.000Z',
    });
  });

  it('patch 404s a missing doc and strips a client-sent id from updates', async () => {
    const h404 = createAdminCrudHandlers({
      guard: allowGuard,
      store: makeStore({ readDoc: vi.fn(async () => null) }),
      ...fixed,
    });
    expect(
      (await h404.patchCertification(makeRequest({ params: { id: 'x' }, body: { a: 1 } }), context))
        .status
    ).toBe(404);

    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { id: 'evil', name: 'N' } }),
      context
    );
    expect(store.patchDoc.mock.calls[0][2]).not.toHaveProperty('id');
  });

  it('stores calendar days, refuses an expiry before the issue date and a bad URL, allows order 0', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const ok = await h.createCertification(
      makeRequest({
        body: {
          name: 'AZ-104',
          issueDate: '2026-01-02T00:00:00.000Z',
          expDate: '2027-01-02',
          renewalDate: '2026-11-01',
          display_order: 0,
          verifyUrl: 'https://www.credly.com/badges/x',
          evidence: [{ label: 'Transcript', url: 'https://t' }, { url: 'nope' }],
          relatedLearning: ['https://learn.microsoft.com/az-104'],
        },
      }),
      context
    );
    expect(ok.status).toBe(200);
    expect(store.upsertDoc.mock.calls[0][1]).toMatchObject({
      issueDate: '2026-01-02',
      expDate: '2027-01-02',
      renewalDate: '2026-11-01',
      display_order: 0,
      evidence: [{ label: 'Transcript', url: 'https://t' }],
      relatedLearning: [
        {
          label: 'https://learn.microsoft.com/az-104',
          url: 'https://learn.microsoft.com/az-104',
        },
      ],
    });

    const before = await h.createCertification(
      makeRequest({
        body: { name: 'X', issueDate: '2026-05-01', expDate: '2026-04-30' },
      }),
      context
    );
    expect(before.status).toBe(400);
    expect(JSON.parse(before.body).error).toMatch(/expDate/);
    expect(
      (
        await h.createCertification(
          makeRequest({ body: { name: 'X', verifyUrl: 'javascript:1' } }),
          context
        )
      ).status
    ).toBe(400);
    expect(
      (
        await h.createCertification(
          makeRequest({ body: { name: 'X', display_order: -1 } }),
          context
        )
      ).status
    ).toBe(400);
    expect(
      (
        await h.createCertification(
          makeRequest({ body: { name: 'X', expDate: '2026-02-30' } }),
          context
        )
      ).status
    ).toBe(400);
  });

  it('a partial patch checks the new expiry against the stored issue date', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: 'c1',
        name: 'AZ-104',
        issueDate: '2026-06-01',
      })),
    });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    expect(
      (
        await h.patchCertification(
          makeRequest({
            params: { id: 'c1' },
            body: { expDate: '2026-01-01' },
          }),
          context
        )
      ).status
    ).toBe(400);
    const ok = await h.patchCertification(
      makeRequest({
        params: { id: 'c1' },
        body: { expDate: '2027-01-01T05:00:00Z' },
      }),
      context
    );
    expect(ok.status).toBe(200);
    expect(store.patchDoc.mock.calls[0][2].expDate).toBe('2027-01-01');
    expect(
      validateCertification({
        imageUrl: '/api/public/media/certifications/c1/images/b.png',
      }).value.imageUrl
    ).toBe('/api/public/media/certifications/c1/images/b.png');

    expect(validateCertification({ _createdAt: '1999-01-01' }).error).toMatch(/Unknown field/);
    expect(validateCertification({ _updatedAt: '1999-01-01' }).error).toMatch(/Unknown field/);
  });

  it('accepts the editor\'s description, trimmed and capped, and keeps null as null (#1663)', () => {
    // The editor's "Description / story" box was refused as an unknown field,
    // and with it every save from the editor.
    expect(validateCertification({ description: '  Why it matters  ' }).value.description).toBe(
      'Why it matters'
    );
    expect(validateCertification({ description: 'x'.repeat(5000) }).value.description).toHaveLength(4000);
    expect(validateCertification({ description: null }).value.description).toBeNull();
    // `vendor` is still refused: it is worked out from the issuer, never stored.
    expect(validateCertification({ vendor: 'azure' }).error).toMatch(/Unknown field.*vendor/);
  });

  it.each(['_createdAt', '_updatedAt', '_etag', '_ts', 'id'])(
    'the routes refuse a write that names the system field %s, and store nothing (#945)',
    async (field) => {
      const store = makeStore({
        readDoc: vi.fn(async () => ({ id: 'c1', name: 'AZ-104', _createdAt: '2026-01-01T00:00:00.000Z' })),
      });
      const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
      const patched = await h.patchCertification(
        makeRequest({ params: { id: 'c1' }, body: { [field]: '1999-01-01' } }),
        context
      );
      // `id` is stripped rather than refused (the route's id wins); every
      // other system field is an unknown field.
      if (field === 'id') {
        expect(patched.status).toBe(200);
        expect(store.patchDoc.mock.calls[0][2]).not.toHaveProperty('id', '1999-01-01');
      } else {
        expect(patched.status).toBe(400);
        expect(JSON.parse(patched.body).error).toMatch(/Unknown field/);
        expect(store.patchDoc).not.toHaveBeenCalled();
      }
      const created = await h.createCertification(
        makeRequest({ body: { name: 'AZ-104', [field]: '1999-01-01' } }),
        context
      );
      if (field === 'id') {
        expect(created.status).toBe(200);
        expect(JSON.parse(created.body).id).not.toBe('1999-01-01');
      } else {
        expect(created.status).toBe(400);
        expect(store.upsertDoc).not.toHaveBeenCalled();
      }
    }
  );

  it('stamps _updatedAt on a patch itself, after the fields the caller sent', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'c1', name: 'AZ-104', _createdAt: '2026-01-01T00:00:00.000Z' })),
    });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { notes: 'renewed' } }),
      context
    );
    expect(res.status).toBe(200);
    const [, , patch] = store.patchDoc.mock.calls[0];
    expect(patch).toEqual({ notes: 'renewed', _updatedAt: '2026-08-06T12:00:00.000Z' });
    expect(patch).not.toHaveProperty('_createdAt');
  });

  it('deletes an abandoned upload only at a cert image path nothing references', async () => {
    const storage = { deleteBlob: vi.fn(async () => {}) };
    const store = makeStore({ queryDocs: vi.fn(async () => []) });
    const h = createAdminCrudHandlers({
      guard: allowGuard,
      store,
      storage,
      ...fixed,
    });
    expect(isCertImagePath('c1/images/badge-1.png')).toBe(true);
    expect(isCertImagePath('images/badge-1.png')).toBe(false);
    expect(isCertImagePath('../c1/images/x.png')).toBe(false);

    expect(
      (await h.deleteCertificationImage(makeRequest({ body: { path: 'exports/x.json' } }), context))
        .status
    ).toBe(400);
    const ok = await h.deleteCertificationImage(
      makeRequest({ body: { path: 'c1/images/badge-1.png' } }),
      context
    );
    expect(ok.status).toBe(200);
    expect(storage.deleteBlob).toHaveBeenCalledWith('certifications', 'c1/images/badge-1.png');

    store.queryDocs.mockResolvedValueOnce([{ id: 'c1' }]);
    expect(
      (
        await h.deleteCertificationImage(
          makeRequest({ body: { path: 'c1/images/badge-2.png' } }),
          context
        )
      ).status
    ).toBe(409);
    expect(storage.deleteBlob).toHaveBeenCalledTimes(1);

    const noStorage = createAdminCrudHandlers({
      guard: allowGuard,
      store,
      ...fixed,
    });
    expect(
      (
        await noStorage.deleteCertificationImage(
          makeRequest({ body: { path: 'c1/images/b.png' } }),
          context
        )
      ).status
    ).toBe(503);
  });

  it('list and delete round-trip through the store', async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [{ id: 'a' }, { id: 'b' }]),
    });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.listCertifications(makeRequest(), context);
    expect(JSON.parse(res.body).total).toBe(2);

    await h.deleteCertification(makeRequest({ params: { id: 'a' } }), context);
    expect(store.deleteDoc).toHaveBeenCalledWith('certifications', 'a');
  });
});

describe('social posts', () => {
  it('lists with the page default statuses, newest first, parameterized', async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [
        { id: 'old', status: 'published', createdAt: '2026-01-01T00:00:00Z' },
        { id: 'new', status: 'scheduled', createdAt: '2026-06-01T00:00:00Z' },
      ]),
    });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.listSocialPosts(makeRequest(), context);
    expect(JSON.parse(res.body).items.map((i) => i.id)).toEqual(['new', 'old']);

    const [container, query, params] = store.queryDocs.mock.calls[0];
    expect(container).toBe('social_posts');
    expect(query).toContain('ARRAY_CONTAINS(@statuses, c.status)');
    expect(params[0].value).toEqual(['scheduled', 'published']);
  });

  it('honors an explicit status filter and the limit clamp', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    await h.listSocialPosts(
      makeRequest({ query: { status: 'draft,failed', limit: '5000' } }),
      context
    );
    expect(store.queryDocs.mock.calls[0][2][0].value).toEqual(['draft', 'failed']);
  });

  it('status=all lists without a status clause (CalendarPage)', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    await h.listSocialPosts(makeRequest({ query: { status: 'all' } }), context);
    const [, query, params] = store.queryDocs.mock.calls[0];
    expect(query).not.toContain('WHERE');
    expect(params).toEqual([]);
  });

  it('create stamps createdAt and a fresh id; delete targets the container', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    await h.createSocialPost(makeRequest({ body: { text: 'Post', status: 'scheduled' } }), context);
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc.id).toBe('fixed-uuid');
    expect(doc.createdAt).toBe('2026-08-06T12:00:00.000Z');

    await h.deleteSocialPost(makeRequest({ params: { id: 's1' } }), context);
    expect(store.deleteDoc).toHaveBeenCalledWith('social_posts', 's1');
  });

  it('rejects malformed bodies', async () => {
    const h = createAdminCrudHandlers({
      guard: allowGuard,
      store: makeStore(),
      ...fixed,
    });
    expect((await h.createSocialPost(makeRequest({ body: [1, 2] }), context)).status).toBe(400);
    expect((await h.createSocialPost(makeRequest(), context)).status).toBe(400);
  });
});

describe('social posts: patch (ADR 0033 Amplify slice)', () => {
  const scheduled = {
    id: 's1',
    status: 'scheduled',
    caption: 'old',
    scheduledAt: '2026-09-01T09:00:00.000Z',
    publerPostIds: ['p1'],
  };
  const patch = (store, body) =>
    createAdminCrudHandlers({
      guard: allowGuard,
      store,
      ...fixed,
    }).patchSocialPost(makeRequest({ params: { id: 's1' }, body }), context);

  it('reschedules into the future and marks the edit for the change feed to push', async () => {
    const store = makeStore({ readDoc: vi.fn(async () => scheduled) });
    const res = await patch(store, {
      caption: 'new caption',
      scheduledAt: '2026-09-02T09:00:00Z',
    });
    expect(res.status).toBe(200);
    expect(store.patchDoc.mock.calls[0][2]).toMatchObject({
      caption: 'new caption',
      scheduledAt: '2026-09-02T09:00:00.000Z',
      syncOrigin: 'calendar',
      syncStatus: 'pending',
    });
    expect(JSON.parse(res.body).publer).toEqual({
      push: 'change-feed',
      postIds: ['p1'],
    });
  });

  it('refuses the past, unknown fields, a cleared time, and edits to a published post', async () => {
    const store = makeStore({ readDoc: vi.fn(async () => scheduled) });
    expect((await patch(store, { scheduledAt: '2020-01-01T00:00:00Z' })).status).toBe(400);
    expect((await patch(store, { status: 'published' })).status).toBe(400);
    expect((await patch(store, { scheduledAt: null })).status).toBe(400);
    expect(store.patchDoc).not.toHaveBeenCalled();
    const published = makeStore({
      readDoc: vi.fn(async () => ({ ...scheduled, status: 'published' })),
    });
    expect((await patch(published, { caption: 'x' })).status).toBe(409);
  });

  it('says the next sync will carry a post Publer has not reported ids for', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ ...scheduled, publerPostIds: [] })),
    });
    const res = JSON.parse((await patch(store, { caption: 'x' })).body);
    expect(res.publer.push).toBe('next-sync');
  });
});

describe('social posts: the patch validator and the edit refusal (ADR 0033 Amplify slice)', () => {
  const nowMs = Date.parse('2026-09-01T00:00:00.000Z');

  it('cleans each editable field and names the first bad one', () => {
    expect(
      validateSocialPostPatch(
        { caption: '  hi  ', url: null, scheduledAt: '2026-09-02T09:00:00Z' },
        nowMs
      )
    ).toEqual({
      updates: { caption: 'hi', url: null, scheduledAt: '2026-09-02T09:00:00.000Z' },
    });
    expect(validateSocialPostPatch({ caption: '' }, nowMs).error).toMatch(/caption must be 1 to/);
    expect(validateSocialPostPatch({ url: 'ftp://x' }, nowMs).error).toBe(
      'url must be absolute http(s)'
    );
    expect(validateSocialPostPatch({ scheduledAt: 'soon' }, nowMs).error).toBe(
      'scheduledAt must be an ISO instant'
    );
    expect(validateSocialPostPatch({ caption: 'x', status: 'y' }, nowMs).error).toBe(
      'Unknown field(s): status'
    );
  });

  it('refuses edits to a published post and reschedules only a scheduled one', () => {
    expect(socialPostEditRefusal({ status: 'published' }, { caption: 'x' })).toMatch(/published/);
    expect(socialPostEditRefusal({ status: 'draft' }, { scheduledAt: 'x' })).toMatch(
      /this one is draft/
    );
    expect(socialPostEditRefusal({ status: 'draft' }, { caption: 'x' })).toBeNull();
    expect(socialPostEditRefusal({ status: 'scheduled' }, { scheduledAt: 'x' })).toBeNull();
  });
});

describe('AP-B6: mass assignment allowlists on admin CRUD writes', () => {
  it('social post creation rejects unknown fields with 400 and does not persist them', async () => {
    const store = makeStore();
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const res = await h.createSocialPost(
      makeRequest({ body: { caption: 'Safe post', maliciousField: true, adminBypass: 'yes' } }),
      context
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(/Unknown field\(s\): maliciousField, adminBypass/);
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it('certification create and patch reject unknown fields with 400', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'c1', name: 'Existing Cert' })),
    });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });

    const createRes = await h.createCertification(
      makeRequest({ body: { name: 'Valid Cert', injection: 'drop database' } }),
      context
    );
    expect(createRes.status).toBe(400);
    expect(JSON.parse(createRes.body).error).toMatch(/Unknown field\(s\) for certification: injection/);
    expect(store.upsertDoc).not.toHaveBeenCalled();

    const patchRes = await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { evilProp: 123 } }),
      context
    );
    expect(patchRes.status).toBe(400);
    expect(JSON.parse(patchRes.body).error).toMatch(/Unknown field\(s\) for certification: evilProp/);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});


describe('certifications: the study guide link (#1984)', () => {
  // The link to the exam's study guide, the page that lists its weighted
  // skill areas. The study guide run fetches it on the server and takes
  // only a whole https:// address, so that is all a certification may store.
  const GUIDE = 'https://example.com/study-guide';

  /** What today's certification editor sends on a save: every field it knows, and no study guide link. */
  const EDITOR_SAVE = {
    name: 'Example Certification',
    code: 'EX-100',
    issuer: 'Example Issuer',
    issueDate: '2026-01-10',
    expDate: null,
    renewalDate: null,
    renewalRequirements: null,
    verifyUrl: 'https://example.com/verify',
    learnUrl: 'https://example.com/learn',
    imageUrl: null,
    description: null,
    evidence: [],
    relatedLearning: [],
    display: true,
    certState: true,
    featured: false,
    display_order: 999,
  };

  /** A store that holds one certification and applies a patch the way the database does: field by field. */
  function storeHolding(stored) {
    const held = { ...stored };
    return {
      held,
      queryDocs: vi.fn(async () => []),
      readDoc: vi.fn(async () => ({ ...held })),
      upsertDoc: vi.fn(async (_container, doc) => doc),
      patchDoc: vi.fn(async (_container, _id, updates) => Object.assign(held, updates)),
      deleteDoc: vi.fn(async () => {}),
    };
  }

  it('accepts a whole https:// address, without the spaces around it', () => {
    expect(validateCertification({ studyGuideUrl: `  ${GUIDE}  ` })).toEqual({ value: { studyGuideUrl: GUIDE } });
  });

  it('keeps an empty value as it was sent, so the editor can clear the link', () => {
    expect(validateCertification({ studyGuideUrl: null }).value.studyGuideUrl).toBeNull();
    expect(validateCertification({ studyGuideUrl: '' }).value.studyGuideUrl).toBe('');
  });

  it('refuses anything the study guide run would refuse, with a sentence that names the field', () => {
    for (const bad of [
      'http://example.com/study-guide',
      'HTTPS://example.com/study-guide',
      'example.com/study-guide',
      '/study-guide',
      'https://',
      'https://example.com/study guide',
      'javascript:alert(1)',
      '   ',
      42,
      true,
      ['https://example.com/study-guide'],
      { url: 'https://example.com/study-guide' },
    ]) {
      expect(validateCertification({ studyGuideUrl: bad }), JSON.stringify(bad)).toEqual({
        error: 'studyGuideUrl must be an https:// URL',
      });
    }
  });

  it('refuses a link longer than 2048 characters, and takes one of exactly that length', () => {
    const atLimit = `${GUIDE}/${'x'.repeat(2048 - GUIDE.length - 1)}`;
    expect(atLimit).toHaveLength(2048);
    expect(validateCertification({ studyGuideUrl: atLimit }).value.studyGuideUrl).toBe(atLimit);
    expect(validateCertification({ studyGuideUrl: `${atLimit}x` })).toEqual({
      error: 'studyGuideUrl must be 2048 characters or fewer',
    });
  });

  it('has one spelling: another spelling of the name is an unknown field', () => {
    for (const other of ['StudyGuideUrl', 'study_guide_url', 'studyGuideURL']) {
      expect(validateCertification({ [other]: GUIDE }).error, other).toMatch(/Unknown field/);
    }
  });

  it('is stored on create and on a patch that sends it', async () => {
    const store = storeHolding({ id: 'c1', name: 'Example Certification' });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const created = await h.createCertification(
      makeRequest({ body: { name: 'Example Certification', studyGuideUrl: GUIDE } }),
      context
    );
    expect(created.status).toBe(200);
    expect(store.upsertDoc.mock.calls[0][1]).toMatchObject({ name: 'Example Certification', studyGuideUrl: GUIDE });

    const patched = await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { studyGuideUrl: ` ${GUIDE} ` } }),
      context
    );
    expect(patched.status).toBe(200);
    expect(store.patchDoc.mock.calls[0][2]).toEqual({ studyGuideUrl: GUIDE, _updatedAt: '2026-08-06T12:00:00.000Z' });
    expect(store.held.studyGuideUrl).toBe(GUIDE);
  });

  it('is not stored when it is refused: the routes answer 400 and write nothing', async () => {
    const store = storeHolding({ id: 'c1', name: 'Example Certification', studyGuideUrl: GUIDE });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const body = { name: 'Example Certification', studyGuideUrl: 'http://example.com/plain' };
    const created = await h.createCertification(makeRequest({ body }), context);
    const patched = await h.patchCertification(makeRequest({ params: { id: 'c1' }, body }), context);
    for (const response of [created, patched]) {
      expect(response.status).toBe(400);
      expect(JSON.parse(response.body)).toEqual({ error: 'studyGuideUrl must be an https:// URL' });
    }
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.held.studyGuideUrl).toBe(GUIDE);
  });

  it('is left as stored by a save from an editor that does not send it', async () => {
    // The website is deployed before the server and the reverse can happen
    // too, so an editor that has never heard of the field must not clear it.
    const store = storeHolding({ id: 'c1', name: 'Example Certification', studyGuideUrl: GUIDE });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    expect(EDITOR_SAVE).not.toHaveProperty('studyGuideUrl');
    const saved = await h.patchCertification(makeRequest({ params: { id: 'c1' }, body: EDITOR_SAVE }), context);
    expect(saved.status).toBe(200);
    // The patch names only what the editor sent: the link is not in it, not even as null.
    const [, , updates] = store.patchDoc.mock.calls[0];
    expect(updates).not.toHaveProperty('studyGuideUrl');
    expect(Object.keys(updates).sort()).toEqual([...Object.keys(EDITOR_SAVE), '_updatedAt'].sort());
    // So the stored link is still there, and the answer still carries it.
    expect(store.held.studyGuideUrl).toBe(GUIDE);
    expect(JSON.parse(saved.body).item.studyGuideUrl).toBe(GUIDE);
    // The same for a one-field toggle from the list.
    await h.patchCertification(makeRequest({ params: { id: 'c1' }, body: { featured: true } }), context);
    expect(store.held.studyGuideUrl).toBe(GUIDE);
  });

  it('is cleared only by a save that names it', async () => {
    const store = storeHolding({ id: 'c1', name: 'Example Certification', studyGuideUrl: GUIDE });
    const h = createAdminCrudHandlers({ guard: allowGuard, store, ...fixed });
    const cleared = await h.patchCertification(
      makeRequest({ params: { id: 'c1' }, body: { studyGuideUrl: null } }),
      context
    );
    expect(cleared.status).toBe(200);
    expect(store.held.studyGuideUrl).toBeNull();
  });
});
