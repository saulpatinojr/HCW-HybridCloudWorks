/**
 * Admin identity + speaker-event RPCs — behavior pinned to the source
 * (:3303/:5010/:5078/:6171/:6236 and lib/admin-auth.js) with the documented
 * Entra adaptations. The load-bearing assertions: bootstrap's three-way gate
 * (locked / allowlisted / super_admin-required), the status endpoint answering
 * from the registry rather than token claims, and the guard cache clear after
 * a role write.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENTRA_ADMIN_APP_ROLE, ENTRA_API_DELEGATED_SCOPE } from './auth/roles.js';
import { ENTRA_REQUIRED_TOKEN_VERSION } from './auth/verify-token.js';
import { ENTRA_LAB_AGENT_APP_ROLE } from './auth/require-agent.js';
import {
  createAdminIdentityHandlers,
  checkBootstrapAllowlist,
  isGuestUser,
  getPermissionsForRole,
  normalizeSpeakerEventDate,
  validateSpeakerEventData,
} from './admin-identity.js';
import {
  SPEAKER_EVENT_COORD_KEYS,
  SPEAKER_EVENT_FIELDS,
  SPEAKER_EVENT_STATUSES,
  SPEAKER_EVENT_TECHNOLOGIES_MAX,
  SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS,
  SPEAKER_EVENT_TEXT_LIMITS,
  SPEAKER_EVENT_URL_MAX_CHARS,
} from './admin-identity/speaker-event-rules.js';
import { STORED_PROVIDER_VALUES } from './cms/content-update-validation.js';

const context = { log: vi.fn(), error: vi.fn() };

const USER = { oid: 'oid-1', email: 'first@hcw.dev', preferred_username: 'first@hcw.dev' };

const guardWith = (over = {}) => ({
  requireUser: vi.fn(async () => ({ user: USER, role: null, error: null })),
  requireRole: vi.fn(async () => ({ user: USER, role: 'editor', error: null })),
  clearCache: vi.fn(),
  ...over,
});
const denyUser = {
  requireUser: vi.fn(async () => ({ user: null, role: null, error: { status: 401, body: '{}' } })),
  requireRole: vi.fn(),
  clearCache: vi.fn(),
};

const makeRequest = (body) => ({
  method: 'POST',
  headers: { get: (k) => (k === 'user-agent' ? 'vitest' : null) },
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

function makeStore(over = {}) {
  return {
    queryDocs: vi.fn(async () => []),
    readDoc: vi.fn(async () => null),
    upsertDoc: vi.fn(async (_c, d) => d),
    patchDoc: vi.fn(async (_c, id, u) => ({ id, ...u })),
    deleteDoc: vi.fn(async () => {}),
    ...over,
  };
}

const fixed = { now: () => new Date('2026-08-07T02:00:00.000Z'), uuid: () => 'fixed-uuid' };

describe('helpers', () => {
  it('permissions map carries the exact source strings the frontend gates on', () => {
    expect(getPermissionsForRole('editor')).toContain('write:content');
    expect(getPermissionsForRole('publisher')).toContain('publish:content');
    expect(getPermissionsForRole('super_admin')).toContain('manage:admins');
    expect(getPermissionsForRole('viewer')).toEqual(['read:content', 'read:dashboard']);
    expect(getPermissionsForRole('nonsense')).toEqual([]);
  });

  it('bootstrap allowlist: locked with no env, matches oid only, refuses email-only, and rejects guest accounts', () => {
    expect(checkBootstrapAllowlist(USER, {}).status).toBe(503);
    expect(checkBootstrapAllowlist(USER, { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' }).ok).toBe(true);
    expect(checkBootstrapAllowlist(USER, { OWNER_ADMIN_UID: 'oid-1' }).ok).toBe(true);
    expect(
      checkBootstrapAllowlist(USER, { CMS_BOOTSTRAP_ALLOWED_EMAILS: 'FIRST@hcw.dev' }).status
    ).toBe(503);
    expect(checkBootstrapAllowlist(USER, { OWNER_ADMIN_UID: 'someone-else' }).status).toBe(403);

    const guestUser = { ...USER, userType: 'Guest' };
    expect(
      checkBootstrapAllowlist(guestUser, { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' }).status
    ).toBe(403);
    expect(isGuestUser({ userType: 'Guest' })).toBe(true);
    expect(isGuestUser({ acct: 1 })).toBe(true);
    expect(isGuestUser({ idp: 'live.com' })).toBe(true);
    expect(isGuestUser({ preferred_username: 'user_gmail.com#EXT#@domain.onmicrosoft.com' })).toBe(true);
    expect(isGuestUser(USER)).toBe(false);
  });

  it('speaker date normalizer answers the calendar day for Date, epoch, string, Timestamp-like, junk', () => {
    expect(normalizeSpeakerEventDate(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01');
    expect(normalizeSpeakerEventDate(1767225600000)).toBe('2026-01-01');
    expect(normalizeSpeakerEventDate('2026-01-01')).toBe('2026-01-01');
    // The leading day is the day the author typed, whatever offset follows it.
    expect(normalizeSpeakerEventDate('2026-01-01T23:30:00-06:00')).toBe('2026-01-01');
    expect(normalizeSpeakerEventDate({ seconds: 1767225600, nanoseconds: 0 })).toBe('2026-01-01');
    expect(normalizeSpeakerEventDate({ _seconds: 1767225600 })).toBe('2026-01-01');
    expect(normalizeSpeakerEventDate('2026-02-30')).toBeNull();
    expect(normalizeSpeakerEventDate('junk')).toBeNull();
    expect(normalizeSpeakerEventDate('')).toBeNull();
  });
});

describe('getCurrentAdminStatus', () => {
  it('401s with isAdmin:false on a bad token', async () => {
    const h = createAdminIdentityHandlers({ guard: denyUser, store: makeStore(), ...fixed });
    const res = await h.getCurrentAdminStatus(makeRequest(), context);
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).isAdmin).toBe(false);
  });

  it('answers from the registry record, not token claims', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: 'oid-1',
        role: 'PUBLISHER',
        active: true,
        permissions: null,
      })),
    });
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    const body = JSON.parse((await h.getCurrentAdminStatus(makeRequest(), context)).body);
    expect(body).toMatchObject({ isAdmin: true, uid: 'oid-1', role: 'publisher', active: true });
    expect(body.permissions).toContain('publish:content'); // derived when record has none
    expect(store.readDoc).toHaveBeenCalledWith('admins', 'oid-1', 'oid-1');
  });

  it('an inactive or missing record is not an admin', async () => {
    const inactive = makeStore({
      readDoc: vi.fn(async () => ({ id: 'oid-1', role: 'editor', active: false })),
    });
    const h1 = createAdminIdentityHandlers({ guard: guardWith(), store: inactive, ...fixed });
    expect(JSON.parse((await h1.getCurrentAdminStatus(makeRequest(), context)).body).isAdmin).toBe(
      false
    );

    const h2 = createAdminIdentityHandlers({ guard: guardWith(), store: makeStore(), ...fixed });
    expect(JSON.parse((await h2.getCurrentAdminStatus(makeRequest(), context)).body).isAdmin).toBe(
      false
    );
  });

  // #503: the frontend used to offer "Bootstrap My Admin Access" to everyone it
  // could not confirm, because it had no way to know the gate. Now it asks.
  it('canBootstrap is true only with no record, no active admins, and an allowlist match', async () => {
    const h = createAdminIdentityHandlers({
      guard: guardWith(),
      store: makeStore(),
      env: { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' },
      ...fixed,
    });
    const body = JSON.parse((await h.getCurrentAdminStatus(makeRequest(), context)).body);
    expect(body).toMatchObject({ isAdmin: false, canBootstrap: true });
  });

  it('canBootstrap is false when another admin is already active', async () => {
    const store = makeStore({ queryDocs: vi.fn(async () => [{ id: 'someone-else' }]) });
    const h = createAdminIdentityHandlers({
      guard: guardWith(),
      store,
      env: { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' },
      ...fixed,
    });
    const body = JSON.parse((await h.getCurrentAdminStatus(makeRequest(), context)).body);
    expect(body.canBootstrap).toBe(false);
  });

  it('canBootstrap is false without an allowlist match, and asks the registry nothing', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, env: {}, ...fixed });
    const body = JSON.parse((await h.getCurrentAdminStatus(makeRequest(), context)).body);
    expect(body.canBootstrap).toBe(false);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  // The owner's case in #503, with the deactivation twist: an account that
  // already has a row must never be offered a self-promotion to super_admin.
  it('canBootstrap is false for a deactivated account that still holds a record', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'oid-1', role: 'super_admin', active: false })),
    });
    const h = createAdminIdentityHandlers({
      guard: guardWith(),
      store,
      env: { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' },
      ...fixed,
    });
    const body = JSON.parse((await h.getCurrentAdminStatus(makeRequest(), context)).body);
    expect(body).toMatchObject({ isAdmin: false, canBootstrap: false });
  });
});

describe('getAuthExpectations', () => {
  const env = { ENTRA_API_AUDIENCE: 'api://api-app-id', ENTRA_TENANT_ID: 'tenant-1' };
  // The route is registered GET-only; the shared makeRequest builds a POST.
  const getRequest = () => ({ ...makeRequest(), method: 'GET' });

  it('refuses an unauthenticated caller with the guard’s own response', async () => {
    const h = createAdminIdentityHandlers({ guard: denyUser, store: makeStore(), env, ...fixed });
    const res = await h.getAuthExpectations(getRequest(), context);
    expect(res.status).toBe(401);
  });

  it('returns what the guard enforces, and no registry read is needed to say so', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, env, ...fixed });
    const res = await h.getAuthExpectations(getRequest(), context);
    expect(res.status).toBe(200);
    // toEqual, not toMatchObject: this is a contract the configuration review
    // page compares a live token against, so a field silently disappearing
    // would turn a verdict into a blank rather than into a failure (#519).
    expect(JSON.parse(res.body)).toEqual({
      expectedAudience: 'api://api-app-id',
      tenantId: 'tenant-1',
      adminAppRole: 'Admin',
      registryContainer: 'admins',
      requiredScope: 'access_as_admin',
      requiredTokenVersion: '2.0',
      labAgentAppRole: 'LabAgent',
    });
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it('does not need the admin role — a role-holder missing from the registry can still ask', async () => {
    const guard = guardWith();
    const h = createAdminIdentityHandlers({ guard, store: makeStore(), env, ...fixed });
    await h.getAuthExpectations(getRequest(), context);
    expect(guard.requireUser).toHaveBeenCalled();
    expect(guard.requireRole).not.toHaveBeenCalled();
  });

  // The point of this endpoint is that the page compares against the API as
  // deployed. Reporting its own literals rather than the guard's constants
  // would let it agree with itself while the guard drifted.
  it('reports the values the guard actually enforces, not copies of them', async () => {
    const h = createAdminIdentityHandlers({
      guard: guardWith(),
      store: makeStore(),
      env,
      ...fixed,
    });
    const body = JSON.parse((await h.getAuthExpectations(getRequest(), context)).body);

    expect(body.adminAppRole).toBe(ENTRA_ADMIN_APP_ROLE);
    expect(body.requiredScope).toBe(ENTRA_API_DELEGATED_SCOPE);
    expect(body.requiredTokenVersion).toBe(ENTRA_REQUIRED_TOKEN_VERSION);
    expect(body.labAgentAppRole).toBe(ENTRA_LAB_AGENT_APP_ROLE);
  });

  it('reports an unset audience as null rather than inventing one', async () => {
    const h = createAdminIdentityHandlers({
      guard: guardWith(),
      store: makeStore(),
      env: {},
      ...fixed,
    });
    const body = JSON.parse((await h.getAuthExpectations(getRequest(), context)).body);
    expect(body.expectedAudience).toBeNull();
    expect(body.tenantId).toBeNull();
  });
});

describe('bootstrapCurrentUserAdmin', () => {
  it('rejects an invalid role before any store access', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    expect(
      (await h.bootstrapCurrentUserAdmin(makeRequest({ role: 'godmode' }), context)).status
    ).toBe(400);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('first admin: locked without allowlist, allowed with it, writes the registry', async () => {
    const env = { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' };
    const store = makeStore(); // no active admins
    const guard = guardWith();
    const h = createAdminIdentityHandlers({ guard, store, env, ...fixed });

    const res = await h.bootstrapCurrentUserAdmin(makeRequest({}), context);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({
      success: true,
      uid: 'oid-1',
      role: 'super_admin',
      initialBootstrap: true,
    });
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc).toMatchObject({ id: 'oid-1', role: 'super_admin', active: true });
    expect(doc.permissions).toContain('manage:admins');
    expect(guard.clearCache).toHaveBeenCalled(); // stale 60s cache must not survive
    expect(guard.requireRole).not.toHaveBeenCalled(); // no admins yet — allowlist path

    const locked = createAdminIdentityHandlers({
      guard: guardWith(),
      store: makeStore(),
      env: {},
      ...fixed,
    });
    expect((await locked.bootstrapCurrentUserAdmin(makeRequest({}), context)).status).toBe(503);
  });

  it('with existing admins: requires super_admin and patches, not replaces', async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [{ id: 'existing-admin' }]),
      readDoc: vi.fn(async () => ({ id: 'oid-1', role: 'editor', createdAt: 'kept' })),
    });
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const h = createAdminIdentityHandlers({ guard, store, env: {}, ...fixed });
    const res = await h.bootstrapCurrentUserAdmin(makeRequest({ role: 'publisher' }), context);
    expect(JSON.parse(res.body).initialBootstrap).toBe(false);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'super_admin');
    expect(store.patchDoc).toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it('denies a non-super_admin when admins already exist', async () => {
    const store = makeStore({ queryDocs: vi.fn(async () => [{ id: 'a' }]) });
    const guard = guardWith({
      requireRole: vi.fn(async () => ({
        user: null,
        role: null,
        error: { status: 403, body: '{}' },
      })),
    });
    const h = createAdminIdentityHandlers({ guard, store, env: {}, ...fixed });
    expect((await h.bootstrapCurrentUserAdmin(makeRequest({}), context)).status).toBe(403);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('rejects initial bootstrap with 409 if one-shot bootstrap has already completed', async () => {
    const env = { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-1' };
    const store = makeStore({
      readDoc: vi.fn(async (container, id) => {
        if (container === 'admin_settings' && id === 'bootstrap-state') {
          return { id: 'bootstrap-state', completed: true };
        }
        return null;
      }),
    });
    const guard = guardWith();
    const h = createAdminIdentityHandlers({ guard, store, env, ...fixed });

    const res = await h.bootstrapCurrentUserAdmin(makeRequest({}), context);
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body).error).toContain('already been completed');
  });

  it('rejects guest user attempting initial bootstrap with 403', async () => {
    const env = { CMS_BOOTSTRAP_ALLOWED_UIDS: 'oid-guest' };
    const guestUser = { oid: 'oid-guest', userType: 'Guest' };
    const guard = guardWith({
      requireUser: vi.fn(async () => ({ user: guestUser, role: null, error: null })),
    });
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard, store, env, ...fixed });

    const res = await h.bootstrapCurrentUserAdmin(makeRequest({}), context);
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).error).toContain('Guest accounts');
  });
});

describe('resetBootstrapState', () => {
  it('requires super_admin role', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: null, role: null, error: { status: 403, body: '{}' } })),
    });
    const h = createAdminIdentityHandlers({ guard, store: makeStore(), ...fixed });
    const res = await h.resetBootstrapState(makeRequest({}), context);
    expect(res.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'super_admin');
  });

  it('resets bootstrap completed flag to false and logs audit mutation', async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'bootstrap-state', completed: true })),
    });
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.resetBootstrapState(makeRequest({}), context);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).success).toBe(true);
    expect(store.upsertDoc).toHaveBeenCalledWith('admin_settings', expect.objectContaining({
      id: 'bootstrap-state',
      completed: false,
      resetBy: 'oid-1',
    }));
  });
});

describe('listAdmins', () => {
  it('requires super_admin role', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: null, role: null, error: { status: 403, body: '{}' } })),
    });
    const h = createAdminIdentityHandlers({ guard, store: makeStore(), ...fixed });
    const res = await h.listAdmins(makeRequest(), context);
    expect(res.status).toBe(403);
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'super_admin');
  });

  it('returns sorted list of admins', async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [
        { id: '2', email: 'zara@hcw.dev', role: 'viewer' },
        { id: '1', email: 'alice@hcw.dev', role: 'super_admin' },
      ]),
    });
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.listAdmins(makeRequest(), context);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.admins).toHaveLength(2);
    expect(body.admins[0].email).toBe('alice@hcw.dev');
    expect(body.admins[1].email).toBe('zara@hcw.dev');
  });
});

describe('updateAdmin and deactivateAdmin', () => {
  it('requires super_admin role', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: null, role: null, error: { status: 403, body: '{}' } })),
    });
    const h = createAdminIdentityHandlers({ guard, store: makeStore(), ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'editor' }), params: { id: 'oid-2' } }, context);
    expect(res.status).toBe(403);
  });

  it('returns 400 if admin id is missing', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const h = createAdminIdentityHandlers({ guard, store: makeStore(), ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'editor' }), params: {} }, context);
    expect(res.status).toBe(400);
  });

  it('returns 404 if admin record does not exist', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const store = makeStore({ readDoc: vi.fn(async () => null) });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'editor' }), params: { id: 'missing' } }, context);
    expect(res.status).toBe(404);
  });

  it('returns 400 on invalid role', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const store = makeStore({ readDoc: vi.fn(async () => ({ id: 'oid-2', role: 'editor', active: true })) });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'invalid_role' }), params: { id: 'oid-2' } }, context);
    expect(res.status).toBe(400);
  });

  it('prevents demoting the last active super admin', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'oid-1', role: 'super_admin', active: true })),
      queryDocs: vi.fn(async () => [{ id: 'oid-1' }]),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'editor' }), params: { id: 'oid-1' } }, context);
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toContain('Cannot demote or deactivate the last active super admin');
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('prevents deactivating the last active super admin', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'oid-1', role: 'super_admin', active: true })),
      queryDocs: vi.fn(async () => [{ id: 'oid-1' }]),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.deactivateAdmin({ ...makeRequest({}), params: { id: 'oid-1' } }, context);
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toContain('Cannot demote or deactivate the last active super admin');
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('updates role and active status, clears guard cache, and writes audit log', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const existing = { id: 'oid-2', role: 'editor', active: true, _etag: '"etag-1"' };
    const store = makeStore({
      readDoc: vi.fn(async () => existing),
      patchDoc: vi.fn(async (_c, id, patch) => ({ ...existing, ...patch })),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'publisher', active: true, reason: 'Promoted' }), params: { id: 'oid-2' } }, context);
    expect(res.status).toBe(200);
    // The write is guarded by the ETag (version stamp) of the record it read.
    expect(store.patchDoc).toHaveBeenCalledWith(
      'admins',
      'oid-2',
      expect.objectContaining({ role: 'publisher', active: true, updatedBy: 'oid-1' }),
      { ifMatch: '"etag-1"' }
    );
    expect(guard.clearCache).toHaveBeenCalled();
    expect(store.upsertDoc).toHaveBeenCalledWith('admin_audit_logs', expect.objectContaining({
      action: 'admin_role_changed',
    }));
  });

  it.each([
    ['updateAdmin', { role: 'super_admin', reason: 'Promoted' }],
    ['deactivateAdmin', {}],
  ])('%s answers 409 and changes nothing when the record changed after it was read', async (handler, body) => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const existing = { id: 'oid-2', role: 'editor', active: true, _etag: '"etag-1"' };
    // The store refuses a guarded write the way Cosmos does: error code 412.
    const store = makeStore({
      readDoc: vi.fn(async () => existing),
      patchDoc: vi.fn(async (_c, _id, _patch, options) => {
        if (options?.ifMatch) throw Object.assign(new Error('Precondition Failed'), { code: 412 });
        return {};
      }),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h[handler]({ ...makeRequest(body), params: { id: 'oid-2' } }, context);
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'The admin record changed since it was read; nothing was saved. Reload and try again.',
    });
    // One attempt, no second write of any kind, no audit row, no cache clear.
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(guard.clearCache).not.toHaveBeenCalled();
  });

  it('still answers 500 when the write fails for another reason', async () => {
    const guard = guardWith({
      requireRole: vi.fn(async () => ({ user: USER, role: 'super_admin', error: null })),
    });
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: 'oid-2', role: 'editor', active: true, _etag: '"etag-1"' })),
      patchDoc: vi.fn(async () => {
        throw Object.assign(new Error('Service Unavailable'), { code: 503 });
      }),
    });
    const h = createAdminIdentityHandlers({ guard, store, ...fixed });
    const res = await h.updateAdmin({ ...makeRequest({ role: 'publisher' }), params: { id: 'oid-2' } }, context);
    expect(res.status).toBe(500);
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe('recordAdminAudit', () => {
  it('validates action and details like the source', async () => {
    const h = createAdminIdentityHandlers({ guard: guardWith(), store: makeStore(), ...fixed });
    expect((await h.recordAdminAudit(makeRequest({}), context)).status).toBe(400);
    expect(
      (await h.recordAdminAudit(makeRequest({ action: 'x'.repeat(121) }), context)).status
    ).toBe(400);
    expect(
      (await h.recordAdminAudit(makeRequest({ action: 'ok', details: [1] }), context)).status
    ).toBe(400);
  });

  it('writes the audit row with the source shape', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    const res = await h.recordAdminAudit(
      makeRequest({ action: 'page_view', details: { route: '/admin/review-queue', sessionId: 's1' } }),
      context
    );
    expect(JSON.parse(res.body)).toEqual({ success: true, auditId: 'fixed-uuid' });
    const [container, doc] = store.upsertDoc.mock.calls[0];
    expect(container).toBe('admin_audit_logs');
    expect(doc).toMatchObject({
      id: 'fixed-uuid',
      action: 'page_view',
      userId: 'oid-1',
      route: '/admin/review-queue',
      sessionId: 's1',
      userAgent: 'vitest',
      compliance: { schemaVersion: 1 },
    });
  });
});

describe('speaker events', () => {
  it('upsert merges by default (patch when present), storing the calendar day', async () => {
    const store = makeStore({ readDoc: vi.fn(async () => ({ id: 'ev1', name: 'kept' })) });
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    await h.upsertSpeakerEvent(
      makeRequest({ docId: 'ev1', data: { name: 'Talk', date: { seconds: 1767225600 } } }),
      context
    );
    expect(store.upsertDoc.mock.calls.some(([c]) => c === 'speakerevents')).toBe(false);
    expect(store.upsertDoc.mock.calls.some(([c, d]) => c === 'admin_audit_logs' && d.action === 'speaker_event_upserted')).toBe(true);
    const patch = store.patchDoc.mock.calls[0][2];
    // A calendar day, not UTC midnight: the admin and the widget read it as the
    // day it names in every zone (ADR 0033 §4).
    expect(patch.date).toBe('2026-01-01');
    expect(patch.updatedBy).toBe('first@hcw.dev');
  });

  it('keeps the leading day of a timestamp string and stamps a merge-create as a creation', async () => {
    const store = makeStore({ readDoc: vi.fn(async () => null) });
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    await h.upsertSpeakerEvent(
      makeRequest({
        docId: 'ev3',
        data: {
          name: 'Evening talk',
          date: '2026-03-14T23:30:00-06:00',
          cfpDeadline: '2026-01-31',
        },
      }),
      context
    );
    expect(store.patchDoc).not.toHaveBeenCalled();
    const eventDoc = store.upsertDoc.mock.calls.find(([c]) => c === 'speakerevents')?.[1];
    expect(eventDoc).toMatchObject({
      id: 'ev3',
      date: '2026-03-14',
      cfpDeadline: '2026-01-31',
      createdAt: '2026-08-07T02:00:00.000Z',
      createdBy: 'first@hcw.dev',
    });
  });

  it('refuses a field the hub does not declare, a bad URL and an unknown status', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    const unknown = await h.upsertSpeakerEvent(
      makeRequest({ docId: 'ev1', data: { name: 'Talk', internalNotes: 'client paid 5k' } }),
      context
    );
    expect(unknown.status).toBe(400);
    // The sentence says what is wrong and repeats nothing that was sent (#2016).
    expect(JSON.parse(unknown.body).error).toBe(
      'The save names a field a talk does not have, so nothing was saved.'
    );
    expect(JSON.parse(unknown.body).error).not.toContain('internalNotes');
    expect(
      (
        await h.upsertSpeakerEvent(
          makeRequest({ docId: 'ev1', data: { eventUrl: 'javascript:alert(1)' } }),
          context
        )
      ).status
    ).toBe(400);
    expect(
      (
        await h.upsertSpeakerEvent(
          makeRequest({ docId: 'ev1', data: { status: 'maybe' } }),
          context
        )
      ).status
    ).toBe(400);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('keeps a session’s own status when it is on the talk’s list, and drops any other without an error', () => {
    const result = validateSpeakerEventData({
      sessions: [
        { title: 'Example Session', status: 'declined' },
        { title: 'Second Session', status: 'delivered', slidesUrl: 'https://s' },
        { title: 'No status' },
        { title: 'Unknown status', status: 'cancelled' },
        { title: 'Not text', status: 7 },
        { title: 'Wrong capitals', status: 'Accepted' },
      ],
    });
    expect(result.error).toBeUndefined();
    const plain = { abstract: '', slidesUrl: null, videoUrl: null };
    expect(result.value.sessions).toEqual([
      { title: 'Example Session', ...plain, status: 'declined' },
      { title: 'Second Session', ...plain, slidesUrl: 'https://s', status: 'delivered' },
      { title: 'No status', ...plain },
      { title: 'Unknown status', ...plain },
      { title: 'Not text', ...plain },
      { title: 'Wrong capitals', ...plain },
    ]);
    // A session with no status carries no `status` key at all, so what an older screen saves is stored as before.
    expect(Object.hasOwn(result.value.sessions[2], 'status')).toBe(false);
    // Every status a talk may have is one a session may have.
    for (const status of SPEAKER_EVENT_STATUSES) {
      expect(
        validateSpeakerEventData({ sessions: [{ title: 'Example Session', status }] }).value.sessions[0].status
      ).toBe(status);
    }
  });

  it('reduces sessions and evidence to their declared shape', () => {
    expect(
      validateSpeakerEventData({
        status: 'accepted',
        sessions: [
          { title: ' Keynote ', abstract: 'x', slidesUrl: 'https://s', videoUrl: 'ftp://no' },
          { title: '' },
        ],
        evidence: [{ label: 'Photos', url: 'https://p' }, { url: 'nope' }],
        attendance: '120.7',
      }).value
    ).toEqual({
      status: 'accepted',
      sessions: [{ title: 'Keynote', abstract: 'x', slidesUrl: 'https://s', videoUrl: null }],
      evidence: [{ label: 'Photos', url: 'https://p' }],
      attendance: 120,
    });
  });

  describe('a talk’s technologies', () => {
    const technologiesOf = (technologies) => validateSpeakerEventData({ technologies });

    it('keeps a talk saved without the field valid, and adds nothing to it', () => {
      const checked = validateSpeakerEventData({ name: 'Example Talk', topic: 'Example Topic' });
      expect(checked.error).toBeUndefined();
      expect(Object.hasOwn(checked.value, 'technologies')).toBe(false);
    });

    it('takes out a key whose value is undefined, so it counts as not sent and never reaches the store', async () => {
      // A request cannot carry `undefined`, but the check is exported. The
      // store reads an undefined value as "delete this field".
      const checked = validateSpeakerEventData({ name: 'Example Talk', technologies: undefined });
      expect(checked.error).toBeUndefined();
      expect(Object.hasOwn(checked.value, 'technologies')).toBe(false);
      expect(checked.value).toEqual({ name: 'Example Talk' });

      // The same through the route, for a body that was not parsed from JSON.
      const store = makeStore({ readDoc: vi.fn(async () => ({ id: 'ev1', technologies: ['Azure'] })) });
      const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
      const saved = await h.upsertSpeakerEvent(
        makeRequest({ docId: 'ev1', data: { name: 'Example Talk', technologies: undefined } }),
        context
      );
      expect(saved.status).toBe(200);
      expect(Object.hasOwn(store.patchDoc.mock.calls[0][2], 'technologies')).toBe(false);
    });

    it('accepts an empty list, and reads null as an empty list', () => {
      expect(technologiesOf([]).value).toEqual({ technologies: [] });
      expect(technologiesOf(null).value).toEqual({ technologies: [] });
    });

    it('stores each technology once, spelled as the provider list stores it, in the order sent', () => {
      expect(technologiesOf(['Terraform', 'azure', 'Azure', 'AWS', 'Terraform']).value).toEqual({
        technologies: ['Terraform', 'Azure', 'Aws'],
      });
    });

    it('accepts every provider a live piece can be filed under', () => {
      const all = Object.values(STORED_PROVIDER_VALUES);
      expect(all.length).toBeGreaterThan(0);
      expect(technologiesOf(all).value).toEqual({ technologies: all });
    });

    it('refuses a name that is not on the list, with a sentence that says what is', () => {
      for (const technologies of [['Example Cloud'], ['Azure', ''], ['Azure', 7], [null], [['Azure']]]) {
        const checked = technologiesOf(technologies);
        expect(checked.value, JSON.stringify(technologies)).toBeUndefined();
        expect(checked.error).toMatch(/^technologies must each be one of: /);
        expect(checked.error).toContain('Azure');
      }
    });

    it('refuses a list with a gap in it, and never stores the gap', () => {
      // No request can send a gap (JSON has none), but the function is
      // exported, so it must not let one through as an entry.
      const gapFirst = [];
      gapFirst[1] = 'Azure'; // the same list as `[ , 'Azure']`
      const gapLast = ['Azure'];
      gapLast.length = 2;
      expect(0 in gapFirst).toBe(false); // a real gap, not a stored undefined
      for (const technologies of [gapFirst, gapLast, new Array(2)]) {
        const checked = technologiesOf(technologies);
        expect(checked.value).toBeUndefined();
        expect(checked.error).toMatch(/^technologies must each be one of: /);
      }
    });

    it('refuses an entry that is too long before reading it as a name', () => {
      // Padding is not a way in: within the limit it is still the name.
      const padded = 'Azure'.padEnd(SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS, ' ');
      expect(technologiesOf([padded]).value).toEqual({ technologies: ['Azure'] });
      for (const tooLong of [`${padded} `, 'x'.repeat(SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS + 1)]) {
        const checked = technologiesOf([tooLong]);
        expect(checked.value).toBeUndefined();
        expect(checked.error).toMatch(/^technologies must each be one of: /);
        // The sentence lists what is allowed; it does not repeat what was sent.
        expect(checked.error).not.toContain('xxxx');
      }
    });

    it('refuses anything that is not a list, and a list that is too long', () => {
      for (const technologies of ['Azure', 42, true, { 0: 'Azure' }]) {
        expect(technologiesOf(technologies).error, JSON.stringify(technologies)).toBe(
          'technologies must be a list'
        );
      }
      const atMost = Array.from({ length: SPEAKER_EVENT_TECHNOLOGIES_MAX }, () => 'Azure');
      expect(technologiesOf(atMost).value).toEqual({ technologies: ['Azure'] });
      expect(technologiesOf([...atMost, 'Azure']).error).toBe(
        `technologies takes at most ${SPEAKER_EVENT_TECHNOLOGIES_MAX} entries`
      );
    });

    it('answers 400 with the sentence and writes nothing when the route is sent a name off the list', async () => {
      const store = makeStore();
      const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
      const refused = await h.upsertSpeakerEvent(
        makeRequest({ docId: 'ev1', data: { name: 'Example Talk', technologies: ['Example Cloud'] } }),
        context
      );
      expect(refused.status).toBe(400);
      expect(JSON.parse(refused.body).error).toMatch(/^technologies must each be one of: /);
      expect(store.upsertDoc).not.toHaveBeenCalled();
      expect(store.patchDoc).not.toHaveBeenCalled();
    });

    it('saves the cleaned list through the route', async () => {
      const store = makeStore({ readDoc: vi.fn(async () => ({ id: 'ev1', name: 'Example Talk' })) });
      const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
      const saved = await h.upsertSpeakerEvent(
        makeRequest({ docId: 'ev1', data: { technologies: ['docker', 'Docker', 'GitHub'] } }),
        context
      );
      expect(saved.status).toBe(200);
      expect(store.patchDoc.mock.calls[0][2].technologies).toEqual(['Docker', 'Github']);
    });
  });

  describe('the type of each field (#1972)', () => {
    const TEXT_FIELDS = Object.keys(SPEAKER_EVENT_TEXT_LIMITS);

    it('holds every plain text field to text, and the list covers the fields the form sends as text', () => {
      expect(TEXT_FIELDS.sort()).toEqual(
        ['audience', 'description', 'eventName', 'feedback', 'location', 'name', 'topic'].sort()
      );
      for (const key of TEXT_FIELDS) {
        for (const wrong of [{ text: 'Example' }, 42, ['Example'], true]) {
          const checked = validateSpeakerEventData({ [key]: wrong });
          expect(checked.value, `${key} ${JSON.stringify(wrong)}`).toBeUndefined();
          expect(checked.error).toBe(`${key} must be text`);
        }
      }
    });

    it('trims text, keeps null, and refuses text over the field’s limit without repeating it', () => {
      const checked = validateSpeakerEventData({ topic: '  Example Topic  ', audience: null });
      expect(checked.value).toEqual({ topic: 'Example Topic', audience: null });
      for (const key of TEXT_FIELDS) {
        const max = SPEAKER_EVENT_TEXT_LIMITS[key];
        // Padding is trimmed before the length is measured.
        expect(validateSpeakerEventData({ [key]: ` ${'x'.repeat(max)} ` }).value).toEqual({
          [key]: 'x'.repeat(max),
        });
        const tooLong = validateSpeakerEventData({ [key]: 'x'.repeat(max + 1) });
        expect(tooLong.value).toBeUndefined();
        expect(tooLong.error).toBe(`${key} takes at most ${max} characters`);
        expect(tooLong.error).not.toContain('xxxx');
      }
    });

    it('holds a web address field to an http(s) address within its limit', () => {
      const base = 'https://example.com/';
      const atMost = base + 'a'.repeat(SPEAKER_EVENT_URL_MAX_CHARS - base.length);
      expect(validateSpeakerEventData({ eventUrl: atMost }).value).toEqual({ eventUrl: atMost });
      expect(validateSpeakerEventData({ eventUrl: `${atMost}a` }).error).toBe(
        `eventUrl takes at most ${SPEAKER_EVENT_URL_MAX_CHARS} characters`
      );
      for (const wrong of [{ href: base }, 42, [base]]) {
        expect(validateSpeakerEventData({ presentationUrl: wrong }).error).toBe(
          'presentationUrl must be an http(s) URL'
        );
      }
    });

    it('keeps a Sessionize id as a number or short text, and refuses anything else', () => {
      expect(validateSpeakerEventData({ eventId: 12345, sessionizeId: ' 12345 ' }).value).toEqual({
        eventId: 12345,
        sessionizeId: '12345',
      });
      expect(validateSpeakerEventData({ eventId: null }).value).toEqual({ eventId: null });
      for (const wrong of [{ id: 1 }, 'x'.repeat(101), Number.NaN, [1]]) {
        expect(validateSpeakerEventData({ sessionizeId: wrong }).error, String(wrong)).toBe(
          'sessionizeId must be a number or a short piece of text'
        );
      }
    });

    it('reads an empty Sessionize id as none, as an empty box is for every other field (#2016)', () => {
      expect(validateSpeakerEventData({ eventId: '', sessionizeId: '   ' })).toEqual({
        value: { eventId: null, sessionizeId: null },
      });
    });

    it('holds the web addresses inside sessions and evidence to the same limit, with a sentence (#2016)', () => {
      const base = 'https://example.com/';
      const atMost = base + 'a'.repeat(SPEAKER_EVENT_URL_MAX_CHARS - base.length);
      const tooLong = `${atMost}a`;
      // At the limit, an address is kept whole.
      expect(
        validateSpeakerEventData({
          sessions: [{ title: 'Example Session', slidesUrl: atMost, videoUrl: atMost }],
          evidence: [{ label: 'Slides', url: atMost }],
        }).value
      ).toEqual({
        sessions: [{ title: 'Example Session', abstract: '', slidesUrl: atMost, videoUrl: atMost }],
        evidence: [{ label: 'Slides', url: atMost }],
      });
      // Over it, the save is refused with a sentence that names the list, not the address.
      for (const key of ['slidesUrl', 'videoUrl']) {
        const checked = validateSpeakerEventData({
          sessions: [{ title: 'Example Session', [key]: tooLong }],
        });
        expect(checked.value, key).toBeUndefined();
        expect(checked.error).toBe(
          `sessions takes web addresses of at most ${SPEAKER_EVENT_URL_MAX_CHARS} characters`
        );
        expect(checked.error).not.toContain('example.com');
      }
      const evidence = validateSpeakerEventData({ evidence: [{ label: 'Slides', url: tooLong }] });
      expect(evidence.value).toBeUndefined();
      expect(evidence.error).toBe(
        `evidence takes web addresses of at most ${SPEAKER_EVENT_URL_MAX_CHARS} characters`
      );
      // Something that is not a web address is still dropped, as before, however long.
      expect(
        validateSpeakerEventData({ evidence: [{ url: `ftp://${'a'.repeat(3000)}` }] }).value
      ).toEqual({ evidence: [] });
    });

    it('keeps location_coords as "lat, lng" text or two numbers under a known pair of names', () => {
      expect(validateSpeakerEventData({ location_coords: ' 41.88, -87.63 ' }).value).toEqual({
        location_coords: '41.88, -87.63',
      });
      for (const [lat, lng] of SPEAKER_EVENT_COORD_KEYS) {
        const coords = { [lat]: 41.88, [lng]: -87.63 };
        expect(validateSpeakerEventData({ location_coords: coords }).value).toEqual({
          location_coords: coords,
        });
      }
      for (const wrong of [{ lat: '41' }, {}, [41, -87], 41, 'x'.repeat(101)]) {
        expect(validateSpeakerEventData({ location_coords: wrong }).error).toBe(
          'location_coords must be "lat, lng" text or an object of numbers'
        );
      }
    });

    it('refuses location_coords text that is not two numbers: the public widget could not put it on the map', () => {
      const notAPair = ['not coordinates', '41.88', '41.88, -87.63, 12', ', -87.63', '41.88,', 'north, west', '41.88; -87.63', '   '];
      for (const wrong of notAPair) {
        expect(validateSpeakerEventData({ location_coords: wrong }).error, wrong).toBe(
          'location_coords must be "lat, lng" text or an object of numbers'
        );
      }
      // Whole numbers, no space after the comma and a minus sign are all fine.
      for (const fine of ['41, -87', '41.88,-87.63', '-33.86, 151.21']) {
        expect(validateSpeakerEventData({ location_coords: fine }).value, fine).toEqual({ location_coords: fine });
      }
    });

    it('refuses a location_coords object under any other names: the field is published as stored', () => {
      const refused = [
        // Names the sender made up, of any length, would be stored and published.
        { ['x'.repeat(5000)]: 1, other: 2 },
        { 'made.up': 1, name: 2 },
        // One name from each of two pairs is not a pair.
        { lat: 41.88, longitude: -87.63 },
        // A known pair with anything beside it.
        { lat: 41.88, lng: -87.63, note: 3 },
        // Half a pair.
        { lat: 41.88 },
      ];
      for (const [index, wrong] of refused.entries()) {
        const checked = validateSpeakerEventData({ location_coords: wrong });
        expect(checked.value, `refused[${index}]`).toBeUndefined();
        expect(checked.error).toBe('location_coords must be "lat, lng" text or an object of numbers');
      }
    });

    it('accepts the pairs of names the public widget reads, and no others', () => {
      // The widget's own list, read as text (the way docker-cms.test.js reads
      // the browser's provider lists), so the two cannot drift apart.
      const widget = readFileSync(
        fileURLToPath(
          new URL('../../../frontend/src/components/widgets/sessionizeEvents.js', import.meta.url)
        ),
        'utf8'
      );
      const list = /const COORD_KEYS = \[([^;]*)\];/.exec(widget);
      expect(list, 'COORD_KEYS in the widget').not.toBeNull();
      const pairs = [...list[1].matchAll(/\['([^']+)', '([^']+)'\]/g)].map(([, lat, lng]) => [
        lat,
        lng,
      ]);
      expect(pairs.length).toBeGreaterThan(0);
      expect(SPEAKER_EVENT_COORD_KEYS).toEqual(pairs);
    });

    it('leaves out a key whose value is undefined, the same way for every field', () => {
      for (const key of SPEAKER_EVENT_FIELDS) {
        const checked = validateSpeakerEventData({ [key]: undefined, topic: 'Example Topic' });
        expect(checked.error, key).toBeUndefined();
        expect(Object.hasOwn(checked.value, key), key).toBe(key === 'topic');
        if (key !== 'topic') expect(checked.value, key).toEqual({ topic: 'Example Topic' });
      }
      const all = Object.fromEntries(SPEAKER_EVENT_FIELDS.map((key) => [key, undefined]));
      expect(validateSpeakerEventData(all).value).toEqual({});
    });

    it('answers 400 with the sentence and writes nothing when the route is sent an object as text', async () => {
      const store = makeStore();
      const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
      const refused = await h.upsertSpeakerEvent(
        makeRequest({ docId: 'ev1', data: { topic: { nested: 'Example' } } }),
        context
      );
      expect(refused.status).toBe(400);
      expect(JSON.parse(refused.body).error).toBe('topic must be text');
      expect(store.upsertDoc).not.toHaveBeenCalled();
      expect(store.patchDoc).not.toHaveBeenCalled();
    });
  });

  it('merge:false replaces wholesale with creation stamps', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    await h.upsertSpeakerEvent(
      makeRequest({ docId: 'ev2', data: { name: 'New talk' }, merge: false }),
      context
    );
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc.mock.calls[0][1]).toMatchObject({
      id: 'ev2',
      name: 'New talk',
      createdAt: '2026-08-07T02:00:00.000Z',
      createdBy: 'first@hcw.dev',
    });
  });

  it('delete 404s a missing event and reports deletedBy on success', async () => {
    const h404 = createAdminIdentityHandlers({ guard: guardWith(), store: makeStore(), ...fixed });
    expect((await h404.deleteSpeakerEvent(makeRequest({ docId: 'nope' }), context)).status).toBe(
      404
    );

    const store = makeStore({ readDoc: vi.fn(async () => ({ id: 'ev1' })) });
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    const res = await h.deleteSpeakerEvent(makeRequest({ docId: 'ev1' }), context);
    expect(JSON.parse(res.body)).toEqual({
      success: true,
      docId: 'ev1',
      deletedBy: 'first@hcw.dev',
    });
    expect(store.deleteDoc).toHaveBeenCalledWith('speakerevents', 'ev1');
  });

  it('400s malformed upsert/delete requests before touching the store', async () => {
    const store = makeStore();
    const h = createAdminIdentityHandlers({ guard: guardWith(), store, ...fixed });
    expect((await h.upsertSpeakerEvent(makeRequest({ data: {} }), context)).status).toBe(400);
    expect(
      (await h.upsertSpeakerEvent(makeRequest({ docId: 'x', data: [1] }), context)).status
    ).toBe(400);
    expect((await h.deleteSpeakerEvent(makeRequest({}), context)).status).toBe(400);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.deleteDoc).not.toHaveBeenCalled();
  });
});
