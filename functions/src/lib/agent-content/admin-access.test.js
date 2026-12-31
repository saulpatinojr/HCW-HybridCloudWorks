import { describe, it, expect, vi } from 'vitest';

import {
  POLICY,
  ADMIN_SECTION_IDS,
  TRANSITION_TARGETS_ALLOWED,
  JOB_TYPES_ALLOWED,
  WORKFLOW_ALERT_ACTIONS_ALLOWED,
  templateToPattern,
  apiPathOf,
  matchPolicy,
  openSection,
  sectionsFor,
  checkBodyRule,
  agentUserFor,
  describePolicy,
  withAgentAccess,
} from './admin-access.js';
import { AGENT_USER, CAPABILITY_IDS, agentUserOf, defaultCapabilities, generateKey } from './keys.js';
import { agentKeyById } from './agent-keys.js';
import { IMPORT_SOURCE_IDS, RECORD_SOURCES, agentSectionOf } from '../record-sources/sources.js';

/** The record sources a switch can open, and the ones that name no switch. */
const KEYED_SOURCES = RECORD_SOURCES.filter((source) => agentSectionOf(source.id));
const UNKEYED_SOURCES = RECORD_SOURCES.filter((source) => !agentSectionOf(source.id));
/** The keyed sources the evidence import files from; the rest are only picked from. */
const IMPORT_SOURCES = KEYED_SOURCES.filter((source) => IMPORT_SOURCE_IDS.includes(source.id));
const PICK_ONLY_SOURCES = KEYED_SOURCES.filter((source) => !IMPORT_SOURCE_IDS.includes(source.id));

/** A key record with every switch on. */
const EVERY_SWITCH_ON = { capabilities: Object.fromEntries(CAPABILITY_IDS.map((id) => [id, true])) };

const SECRET = generateKey();
const RECORD = { id: 'agent_content_key:koda', capabilities: defaultCapabilities() };

/** A request as the guard sees it: method, URL, headers, and a cloneable JSON body. */
function request({ method = 'GET', path = 'cms/content', key = SECRET, body = undefined, token = null, cloneable = true } = {}) {
  const headers = new Map();
  if (key) headers.set('authorization', `Bearer ${key}`);
  if (token) headers.set('authorization', `Bearer ${token}`);
  const req = {
    method,
    url: `https://api-azure.hybridcloudworks.com/api/${path}?x=1`,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    json: async () => {
      if (body === 'invalid') throw new SyntaxError('bad json');
      return body;
    },
  };
  if (cloneable) req.clone = () => ({ ...req, clone: undefined });
  return req;
}

function setup({ record = RECORD, user = AGENT_USER, agentError = null, env = { BRAIN_OWNER_OID: 'owner-oid', BRAIN_OWNER_TENANT_ID: 'owner-tid' } } = {}) {
  const roleGuard = {
    requireRole: vi.fn(async () => ({ user: { oid: 'human' }, role: 'editor', error: null })),
    requireUser: vi.fn(async () => ({ user: { oid: 'human' }, role: null, error: null })),
    clearCache: vi.fn(),
  };
  const agentGuard = {
    authenticate: vi.fn(async () =>
      agentError ? { record: null, user: null, error: agentError } : { record, user, error: null }
    ),
  };
  const audits = [];
  const guard = withAgentAccess(roleGuard, { agentGuard, auditDenial: (entry) => audits.push(entry), env });
  return { guard, roleGuard, agentGuard, audits };
}

describe('the policy table', () => {
  it('never lists a DELETE, and lists each method and route once', () => {
    expect(POLICY.some((row) => row.method === 'DELETE')).toBe(false);
    const keys = POLICY.map((row) => `${row.method} ${row.route}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('lists none of the publishing, deleting, settings, secrets or admin routes', () => {
    const routes = new Set(POLICY.map((row) => row.route));
    for (const never of [
      'publishContent', 'saveContentSchedule', 'unscheduleContent', 'unpublishContentToInspected',
      'softDeleteLivePage', 'cleanLegacyStatusLabels', 'deleteContentItem', 'deleteRejectedContent',
      'deleteSpeakerEvent',
      'deleteContentGeneratedImage', 'deleteCuratedGeneratedImage', 'cms/content/slug',
      'cms/content/{id}', 'cms/secrets', 'cms/credentials', 'cms/admins', 'cms/admins/{id}',
      'cms/bootstrap/reset', 'cms/settings', 'cms/platform-settings/{setting}', 'cms/ai-routing',
      'cms/labs/coder-token', 'cms/labs/agents', 'cms/brain/reindex', 'cms/brain/sync',
      // The owner's window on what the keys sent to the Second Brain (#2476).
      'cms/brain/captures', 'cms/brain/captures/router', 'cms/brain/captures/{receiptId}/rescue',
      'cms/brain/captures/{receiptId}/note', 'cms/brain/captures/{receiptId}/route',
      'cms/newsletters', 'cms/social-posts', 'cms/calendar', 'publishSnapshot',
      'cms/podcast/transcripts/{id}/publish', 'cms/integration-status PUT', 'cms/agent-content/key',
      'cms/config/{collection}', 'cms/keyword-config',
      // Sending an alert to the owner's phone again is a person's choice,
      // and so are the Telegram test and the reminders sheet's writes.
      'cms/alerts/resend', 'cms/platform-settings/reminders/test',
      // These three unpublish without a body rule to stop them: inspection
      // and reset write a published item back to ingested, review withdraws
      // an episode to draft (Copilot review, 2026-11-01).
      'requestContentInspection', 'resetContentReviewState', 'cms/listen-and-learn/review',
    ]) {
      if (never === 'cms/settings' || never === 'cms/platform-settings/{setting}') {
        // Read is allowed (the editor's pickers; Platform Settings since the
        // owner's request of 2026-11-10, "all platform items"); a write is
        // not: autoposting there decides what is published.
        expect(POLICY.some((row) => row.route === never && row.method !== 'GET')).toBe(false);
        continue;
      }
      expect(routes.has(never.replace(/ PUT$/, '')) && POLICY.some((r) => r.route === never.replace(/ PUT$/, '') && r.method === 'PUT'), never).toBe(false);
      if (!never.endsWith(' PUT')) expect(routes.has(never), never).toBe(false);
    }
  });

  it('puts every row under a section switch the key record knows', () => {
    for (const row of POLICY) {
      for (const section of row.sections) {
        expect(ADMIN_SECTION_IDS, `${row.method} ${row.route}`).toContain(section);
        expect(CAPABILITY_IDS).toContain(section);
      }
    }
  });

  it('grants super_admin only to the Cloudflare changes, each behind its own Cloudflare switch (#1905)', () => {
    const writes = POLICY.filter((row) => row.role === 'super_admin').map((row) => `${row.method} ${row.route} ${row.sections.join(',')}`);
    expect(writes.sort()).toEqual(
      [
        'PATCH cms/cloudflare/settings/{settingId} admin.cloudflare.settings',
        'POST cms/cloudflare/purge admin.cloudflare.settings',
        'POST cms/cloudflare/dns admin.cloudflare.dns',
        'PATCH cms/cloudflare/dns/{recordId} admin.cloudflare.dns',
        'PUT cms/cloudflare/rulesets/phases/{phase} admin.cloudflare.rules',
      ].sort()
    );
    // Every Cloudflare row is under a Cloudflare switch, and every Cloudflare switch opens only Cloudflare routes.
    for (const row of POLICY) {
      const cloudflareRoute = row.route.startsWith('cms/cloudflare/');
      const cloudflareSection = row.sections.some((section) => section.startsWith('admin.cloudflare'));
      expect(cloudflareRoute, `${row.method} ${row.route}`).toBe(cloudflareSection);
      if (cloudflareRoute) expect(row.sections).toHaveLength(1);
      if (cloudflareRoute && row.method === 'GET') expect(row.sections).toEqual(['admin.cloudflare']);
      if (cloudflareRoute && row.method !== 'GET') expect(row.role).toBe('super_admin');
    }
  });

  it('grants publisher only to the Doc Vault and the workflow-alert actions, and viewer only to reads', () => {
    for (const row of POLICY) {
      if (row.role === 'publisher') {
        expect(row.route.startsWith('cms/doc-vault') || row.route === 'updateWorkflowAlert', row.route).toBe(true);
      }
      if (row.route.startsWith('cms/doc-vault')) expect(row.role).toBe('publisher');
    }
    // The alert actions are held to acknowledge, resolve and reopen by a body rule.
    for (const row of POLICY.filter((r) => r.route === 'updateWorkflowAlert')) {
      expect(row.body).toEqual([{ field: 'action', allow: WORKFLOW_ALERT_ACTIONS_ALLOWED }]);
    }
  });

  it('opens every Platform page and the alerting around it under the Platform switch (owner request 2026-11-10)', () => {
    const platform = new Set(POLICY.filter((row) => row.sections.includes('admin.platform')).map((row) => `${row.method} ${row.route}`));
    for (const route of [
      'GET cms/health/probe-results', 'POST getOpsHealthSnapshot', 'GET cms/integration-status', 'POST connectionProbe',
      'GET cms/cost/summary', 'GET cms/search-console', 'POST cms/search-console/run', 'GET cms/alerts/recent',
      'GET cms/calendar-alerts', 'GET cms/platform-settings/{setting}', 'GET cms/platform-settings/history',
      'POST updateWorkflowAlert', 'PATCH updateWorkflowAlert', 'GET getJob', 'POST getJob', 'POST getQueueSnapshot',
    ]) {
      expect(platform.has(route), route).toBe(true);
    }
  });

  it('acts as the owner only on the Second Brain', () => {
    for (const row of POLICY) expect(row.asOwner, row.route).toBe(row.route.startsWith('cms/brain/'));
  });
});

describe('matching', () => {
  it('turns a template into a pattern that binds one segment per {param} and the rest for {*param}', () => {
    expect(templateToPattern('cms/drafts/{id}').test('cms/drafts/abc')).toBe(true);
    expect(templateToPattern('cms/drafts/{id}').test('cms/drafts/abc/send-to-review')).toBe(false);
    expect(templateToPattern('cms/ambassador/files/{container}/{*blobPath}').test('cms/ambassador/files/evidence/a/b/c.png')).toBe(true);
    expect(templateToPattern('cms/listen-and-learn').test('cms/listen-and-learn.evil')).toBe(false);
  });

  it('reads the path after /api/ from the URL, without query or trailing slash, case-insensitively', () => {
    expect(apiPathOf({ url: 'https://h/api/transitionContentStatus?x=1' })).toBe('transitionContentStatus');
    expect(apiPathOf({ url: 'https://h/api/cms/drafts/' })).toBe('cms/drafts');
    expect(apiPathOf({ url: 'not a url' })).toBe('not a url');
    expect(apiPathOf({})).toBe('');
    // Malformed percent-encoding is no route, not a throw.
    expect(apiPathOf({ url: 'https://h/api/cms/drafts/%ZZ' })).toBe('');
    expect(matchPolicy('get', 'CMS/Content')?.route).toBe('cms/content');
  });

  it('never matches a DELETE, even on a listed route', () => {
    expect(matchPolicy('DELETE', 'cms/drafts/abc')).toBeNull();
    expect(matchPolicy('DELETE', 'cms/doc-vault/abc')).toBeNull();
    expect(matchPolicy('PUT', 'cms/drafts/abc')?.route).toBe('cms/drafts/{id}');
  });

  it('is refused the route that makes old pictures public: it is not in the list', () => {
    expect(matchPolicy('POST', 'cms/images/recover')).toBeNull();
  });

  it('is refused the route that reads a stored document for a form: it is not in the list', () => {
    // Its neighbours are listed, so this is the list saying no, not a typo in the path.
    expect(matchPolicy('GET', 'cms/doc-vault/abc/attachments')?.route).toBe('cms/doc-vault/{id}/attachments');
    expect(matchPolicy('POST', 'cms/doc-vault/abc/scan')).toBeNull();
    expect(matchPolicy('GET', 'cms/doc-vault/abc/scan')).toBeNull();
  });

  it('is refused the routes that write notes about a stored file and that add, remove or rename a folder', () => {
    // Its neighbours are listed, so this is the list saying no, not a typo in the path.
    expect(matchPolicy('POST', 'cms/doc-vault')?.route).toBe('cms/doc-vault');
    // Every row of the table whose template fits the path, whatever its method.
    const rowsFitting = (path) =>
      POLICY.filter((row) => row.pattern.test(path)).map((row) => `${row.method} ${row.route}`);
    expect(rowsFitting('cms/doc-vault/abc/notes')).toEqual([]);
    expect(rowsFitting('cms/doc-vault/folders/remove')).toEqual([]);
    expect(rowsFitting('cms/doc-vault/folders/rename')).toEqual([]);
    // `cms/doc-vault/folders` has the shape of one document's address, so the two
    // rows for reading and saving a document fit it. Neither is a POST, the only
    // method the folder route answers, and a document's id is never "folders"
    // (doc-vault/folder-store.js), so those two answer "no such document".
    expect(rowsFitting('cms/doc-vault/folders')).toEqual([
      'GET cms/doc-vault/{id}',
      'PUT cms/doc-vault/{id}',
    ]);
    for (const path of [
      'cms/doc-vault/abc/notes',
      'cms/doc-vault/folders',
      'cms/doc-vault/folders/remove',
      'cms/doc-vault/folders/rename',
    ]) {
      expect(matchPolicy('POST', path), path).toBeNull();
      expect(matchPolicy('DELETE', path), path).toBeNull();
    }
  });

  it('opens the upload row through the section that owns the container asked for', () => {
    const uploads = matchPolicy('POST', 'cms/uploads/covers');
    expect(uploads.sections).toEqual(['admin.pipeline', 'admin.spotlight']);
    // Article images (content, blogs, covers) are Pipeline's; certification and speaker-event images are Spotlight's.
    for (const container of ['content', 'blogs', 'covers']) expect(sectionsFor(uploads, `cms/uploads/${container}`)).toEqual(['admin.pipeline']);
    for (const container of ['certifications', 'speakerevents']) expect(sectionsFor(uploads, `cms/uploads/${container}`)).toEqual(['admin.spotlight']);
    expect(sectionsFor(uploads, 'cms/uploads/other')).toEqual([]);
    expect(sectionsFor(uploads, 'cms/uploads/hasOwnProperty')).toEqual([]);
    expect(openSection(uploads, { capabilities: { 'admin.pipeline': false } }, 'cms/uploads/covers')).toBeNull();
    expect(openSection(uploads, { capabilities: { 'admin.pipeline': false } }, 'cms/uploads/certifications')).toBe('admin.spotlight');
    expect(openSection(uploads, { capabilities: { 'admin.pipeline': false, 'admin.spotlight': false } }, 'cms/uploads/certifications')).toBeNull();
    // A row without segments is opened by any of its sections, as before.
    const brain = matchPolicy('GET', 'cms/brain/items');
    expect(sectionsFor(brain, 'cms/brain/items')).toEqual(brain.sections);
  });

  it('opens the record sources row through the switch each source names, and for no other name', () => {
    const records = matchPolicy('GET', 'cms/records/content');
    expect(records.route).toBe('cms/records/{source}');
    expect(records.role).toBe('editor');
    // One switch per source, read from the one list of sources (record-sources/sources.js).
    expect(KEYED_SOURCES.map((source) => source.id)).toEqual(['speaking', 'certifications', 'content', 'designs', 'labs']);
    // The built-in designs open with the Pipeline switch and the labs with Enhanced.
    expect(sectionsFor(records, 'cms/records/designs')).toEqual(['admin.pipeline']);
    expect(sectionsFor(records, 'cms/records/labs')).toEqual(['admin.enhanced']);
    for (const source of KEYED_SOURCES) {
      expect(sectionsFor(records, `cms/records/${source.id}`), source.id).toEqual([source.agentSection]);
      expect(records.sections, source.id).toContain(source.agentSection);
      expect(openSection(records, { capabilities: { [source.agentSection]: false } }, `cms/records/${source.id}`), source.id).toBeNull();
    }
    expect(sectionsFor(records, 'cms/records/speaking')).toEqual(['admin.spotlight']);
    expect(sectionsFor(records, 'cms/records/content')).toEqual(['admin.pipeline']);
    // Spotlight on does not open the Pipeline's source, and the reverse.
    expect(openSection(records, { capabilities: { 'admin.pipeline': false, 'admin.spotlight': true } }, 'cms/records/content')).toBeNull();
    expect(openSection(records, { capabilities: { 'admin.pipeline': true, 'admin.spotlight': false } }, 'cms/records/speaking')).toBeNull();
    for (const name of ['workshops', 'Content', 'hasOwnProperty']) expect(sectionsFor(records, `cms/records/${name}`), name).toEqual([]);
    // Listing only: no other method on the route is in the table.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(matchPolicy(method, 'cms/records/content'), method).toBeNull();
  });

  it('opens nothing for a record source that names no switch, whatever switches a key has on', () => {
    expect(UNKEYED_SOURCES.map((source) => source.id)).toEqual(['recordings']);
    const records = matchPolicy('GET', 'cms/records/recordings');
    const list = matchPolicy('GET', 'cms/ambassador/evidence/sources/recordings');
    for (const source of UNKEYED_SOURCES) {
      // The route that lists a source: no switch opens this one.
      expect(sectionsFor(records, `cms/records/${source.id}`), source.id).toEqual([]);
      expect(openSection(records, EVERY_SWITCH_ON, `cms/records/${source.id}`), source.id).toBeNull();
      // The import's own list takes a source name too, and opens nothing for it either.
      expect(sectionsFor(list, `cms/ambassador/evidence/sources/${source.id}`), source.id).toEqual([]);
      expect(openSection(list, EVERY_SWITCH_ON, `cms/ambassador/evidence/sources/${source.id}`), source.id).toBeNull();
    }
    // And no switch is asked for on its account: the row's switches are the ones the other sources name.
    expect([...records.sections].sort()).toEqual(['admin.enhanced', 'admin.pipeline', 'admin.spotlight']);
  });

  it('has no row for cms/recordings: a key can call neither its list nor the one-recording read', () => {
    for (const [method, path] of [
      ['GET', 'cms/recordings'],
      ['GET', 'cms/recordings/rec-1'],
      ['POST', 'cms/recordings'],
      ['PATCH', 'cms/recordings/rec-1'],
    ]) {
      expect(matchPolicy(method, path), `${method} ${path}`).toBeNull();
    }
    expect(POLICY.filter((row) => row.route.startsWith('cms/recordings'))).toEqual([]);
  });

  it('refuses a key those routes whatever its switches, and writes each refusal down', async () => {
    const { guard, roleGuard, audits } = setup({ record: { id: 'agent_content_key:koda', ...EVERY_SWITCH_ON } });
    const paths = [
      'cms/recordings',
      'cms/recordings/rec-1',
      'cms/records/recordings',
      'cms/ambassador/evidence/sources/recordings',
    ];
    for (const path of paths) {
      const result = await guard.requireRole(request({ path }), 'editor');
      expect(result.error?.status, path).toBe(403);
    }
    expect(roleGuard.requireRole).not.toHaveBeenCalled();
    expect(audits.map((row) => row.reason)).toEqual(paths.map(() => 'route-not-allowed'));
    // The concrete path, which holds an id, is never written down.
    expect(JSON.stringify(audits)).not.toContain('rec-1');
  });

  it('keeps the import list row under Spotlight for every source, and opens it for no other name', () => {
    const list = matchPolicy('GET', 'cms/ambassador/evidence/sources/content');
    expect(list.route).toBe('cms/ambassador/evidence/sources/{sourceModule}');
    expect(list.sections).toEqual(['admin.spotlight']);
    const path = (name) => `cms/ambassador/evidence/sources/${name}`;
    expect(IMPORT_SOURCES.map((source) => source.id)).toEqual(['speaking', 'certifications', 'content']);
    // A source that is only picked from is not an import source: its name opens nothing here.
    expect(PICK_ONLY_SOURCES.map((source) => source.id)).toEqual(['designs', 'labs']);
    for (const source of PICK_ONLY_SOURCES) expect(sectionsFor(list, path(source.id)), source.id).toEqual([]);
    for (const source of IMPORT_SOURCES) {
      // The table asks for Spotlight whatever the source: it cannot ask for two switches at once.
      expect(sectionsFor(list, path(source.id)), source.id).toEqual(['admin.spotlight']);
      // A key that could list here before still can, with the same switch.
      expect(openSection(list, { capabilities: { 'admin.spotlight': true, 'admin.pipeline': false } }, path(source.id)), source.id).toBe('admin.spotlight');
      // And no key gains: the Pipeline switch alone opens nothing here, not even the Pipeline's own source.
      expect(openSection(list, { capabilities: { 'admin.spotlight': false, 'admin.pipeline': true } }, path(source.id)), source.id).toBeNull();
    }
    for (const name of ['workshops', 'Content', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(sectionsFor(list, path(name)), name).toEqual([]);
  });

  it('leaves the import row under Spotlight alone: its source name is in the body, which the handler checks', () => {
    const row = matchPolicy('POST', 'cms/ambassador/evidence/import');
    expect(row.sections).toEqual(['admin.spotlight']);
    expect(row.segments).toBeNull();
    expect(row.body).toBeNull();
  });
});

describe('the Session Catalog is closed to every agent key (#2451)', () => {
  it.each([
    'cms/session-catalog',
    'cms/session-catalog/example-session-a',
    'cms/session-catalog/example-session-a/profile',
    'cms/session-catalog/example-session-a/sheet',
  ])('no row opens %s', (path) => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(matchPolicy(method, path), `${method} ${path}`).toBeNull();
    }
  });
});

describe('body rules', () => {
  const transition = matchPolicy('POST', 'transitionContentStatus');
  const enqueue = matchPolicy('POST', 'enqueueJob');
  const create = matchPolicy('POST', 'createContentItem');

  it('lets a transition reach the review states and never published or archived', async () => {
    for (const target of TRANSITION_TARGETS_ALLOWED) {
      expect(await checkBodyRule(transition, request({ body: { newStatus: target } }))).toEqual({ ok: true });
    }
    for (const target of ['published', 'archived', '', undefined]) {
      expect((await checkBodyRule(transition, request({ body: { newStatus: target } }))).ok).toBe(false);
    }
  });

  it('lets a job be enqueued only for the producing types', async () => {
    for (const type of JOB_TYPES_ALLOWED) {
      expect(await checkBodyRule(enqueue, request({ body: { type } }))).toEqual({ ok: true });
    }
    expect((await checkBodyRule(enqueue, request({ body: { type: 'publish-content' } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(enqueue, request({ body: { type: ' forge-article ' } }))).ok).toBe(true);
  });

  it('lets a workflow alert be acknowledged, resolved or reopened, and nothing else', async () => {
    const update = POLICY.find((row) => row.method === 'POST' && row.route === 'updateWorkflowAlert');
    for (const action of WORKFLOW_ALERT_ACTIONS_ALLOWED) {
      expect(await checkBodyRule(update, request({ body: { alertId: 'a', action } }))).toEqual({ ok: true });
    }
    for (const action of ['delete', 'purge', '']) {
      expect((await checkBodyRule(update, request({ body: { alertId: 'a', action } }))).reason, action).toBe('body-not-allowed');
    }
  });

  it('refuses a create whose item (under `data`, where the handler reads it) asks to be born published or live, and allows one that does not say', async () => {
    expect((await checkBodyRule(create, request({ body: { data: { contentStatus: 'published' } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { contentStatus: 'archived' } } }))).reason).toBe('body-not-allowed');
    // The older spellings are stored as given and read as published (lib/public-reads.js), so they are refused too.
    for (const alias of ['published_blog', 'published_news', 'published_both']) {
      expect((await checkBodyRule(create, request({ body: { data: { contentStatus: alias } } }))).reason).toBe('body-not-allowed');
    }
    // A value that is not a plain string, boolean or number is refused outright: the handler
    // stores it as given and String(['published']) reads back as 'published'.
    expect((await checkBodyRule(create, request({ body: { data: { contentStatus: ['published'] } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { contentStatus: { toString: 'x' } } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { Live: [true] } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { Status: ['Live'] } } }))).reason).toBe('body-not-allowed');
    expect(await checkBodyRule(create, request({ body: { data: { contentStatus: null, Live: false } } }))).toEqual({ ok: true });
    // approved_blog maps to approved, a review state, which the key may ask for.
    expect(await checkBodyRule(create, request({ body: { data: { contentStatus: 'approved_blog' } } }))).toEqual({ ok: true });
    expect((await checkBodyRule(create, request({ body: { data: { Live: true } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { Status: 'Live' } } }))).reason).toBe('body-not-allowed');
    expect((await checkBodyRule(create, request({ body: { data: { Status: 'published' } } }))).reason).toBe('body-not-allowed');
    expect(await checkBodyRule(create, request({ body: { data: { Status: 'Draft' } } }))).toEqual({ ok: true });
    expect(await checkBodyRule(create, request({ body: { data: { title: 'x', contentStatus: 'drafting' } } }))).toEqual({ ok: true });
    expect(await checkBodyRule(create, request({ body: { data: { title: 'x' } } }))).toEqual({ ok: true });
    // The top level is not where the handler reads, so a status there is neither refused nor honoured.
    expect(await checkBodyRule(create, request({ body: { contentStatus: 'published', data: { title: 'x' } } }))).toEqual({ ok: true });
  });

  it('lets a book or chapter be restored but not archived', async () => {
    const book = POLICY.find((row) => row.method === 'PATCH' && row.route === 'cms/listen-and-learn/{platform}/{examCode}');
    const chapter = POLICY.find((row) => row.method === 'PATCH' && row.route.endsWith('/chapters/{chapterId}'));
    for (const row of [book, chapter]) {
      expect((await checkBodyRule(row, request({ body: { archived: true } }))).reason).toBe('body-not-allowed');
      expect((await checkBodyRule(row, request({ body: { archived: [true] } }))).reason).toBe('body-not-allowed');
      expect(await checkBodyRule(row, request({ body: { archived: false } }))).toEqual({ ok: true });
      expect(await checkBodyRule(row, request({ body: { title: 'Renamed' } }))).toEqual({ ok: true });
    }
  });

  it('fails closed on a body it cannot read, and reads a clone so the handler still gets the body', async () => {
    expect((await checkBodyRule(transition, request({ body: 'invalid' }))).reason).toBe('body-unreadable');
    expect((await checkBodyRule(transition, request({ body: ['approved'] }))).reason).toBe('body-unreadable');
    const req = request({ body: { newStatus: 'approved' } });
    const clone = vi.spyOn(req, 'clone');
    await checkBodyRule(transition, req);
    expect(clone).toHaveBeenCalledTimes(1);
  });
});

describe('withAgentAccess', () => {
  it('leaves a token request to the role guard, untouched', async () => {
    const { guard, roleGuard, agentGuard } = setup();
    const req = request({ key: null, token: 'eyJhbGciOiJSUzI1NiJ9.e30.sig' });
    const result = await guard.requireRole(req, 'editor');
    expect(result.role).toBe('editor');
    expect(roleGuard.requireRole).toHaveBeenCalledWith(req, 'editor');
    expect(agentGuard.authenticate).not.toHaveBeenCalled();
  });

  it('lets the key through a listed route as koda (agent) with the row’s role', async () => {
    const { guard, roleGuard, audits } = setup();
    const result = await guard.requireRole(request({ method: 'POST', path: 'cms/drafts' }), 'editor');
    expect(result.error).toBeNull();
    expect(result.role).toBe('editor');
    expect(result.user).toMatchObject({ oid: 'agent:koda', preferred_username: 'koda (agent)', agent: 'koda' });
    expect(roleGuard.requireRole).not.toHaveBeenCalled();
    expect(audits).toEqual([]);
  });

  it('refuses a route that is not listed, with an audit row naming it and never the key', async () => {
    const { guard, audits } = setup();
    const result = await guard.requireRole(request({ method: 'POST', path: 'publishContent' }), 'publisher');
    expect(result.error.status).toBe(403);
    expect(JSON.parse(result.error.body)).toEqual({ ok: false, error: 'This key may not call that route.' });
    expect(audits).toEqual([
      expect.objectContaining({ kind: 'agent-content-denial', agent: 'koda', surface: 'admin', reason: 'route-not-allowed', method: 'POST', route: 'unlisted' }),
    ]);
    expect(JSON.stringify(audits)).not.toContain(SECRET.slice(5));
    // The concrete path never reaches the row: its segments can be document ids.
    expect(JSON.stringify(audits)).not.toContain('publishContent');
  });

  it('answers a malformed path with the audited 403, never a throw past the key check', async () => {
    const { guard, audits } = setup();
    const result = await guard.requireRole(request({ method: 'GET', path: 'cms/drafts/%ZZ' }), 'editor');
    expect(result.error.status).toBe(403);
    expect(audits[0]).toMatchObject({ reason: 'route-not-allowed', route: 'unlisted' });
  });

  it('refuses every DELETE, listed route or not', async () => {
    const { guard, audits } = setup();
    for (const path of ['cms/drafts/abc', 'cms/doc-vault/abc', 'cms/content/abc', 'cms/certifications/abc']) {
      const result = await guard.requireRole(request({ method: 'DELETE', path }), 'editor');
      expect(result.error.status, path).toBe(403);
    }
    expect(audits.map((a) => a.reason)).toEqual(['route-not-allowed', 'route-not-allowed', 'route-not-allowed', 'route-not-allowed']);
  });

  it('refuses a route whose section switch is off, naming the section', async () => {
    const record = { capabilities: { ...defaultCapabilities(), 'admin.spotlight': false } };
    const { guard, audits } = setup({ record });
    const result = await guard.requireRole(request({ method: 'GET', path: 'cms/certifications' }), 'editor');
    expect(result.error.status).toBe(403);
    expect(audits[0]).toMatchObject({ reason: 'section-off', section: 'admin.spotlight', route: 'cms/certifications' });
    // The upload route follows its container: certification images are Spotlight's and close with it,
    // article images are Pipeline's and stay open; a container the map does not know is not a route at all.
    const certs = await guard.requireRole(request({ method: 'POST', path: 'cms/uploads/certifications' }), 'editor');
    expect(certs.error.status).toBe(403);
    expect(audits.at(-1)).toMatchObject({ reason: 'section-off', section: 'admin.spotlight', route: 'cms/uploads/{container}' });
    expect((await guard.requireRole(request({ method: 'POST', path: 'cms/uploads/content' }), 'editor')).error).toBeNull();
    const other = await guard.requireRole(request({ method: 'POST', path: 'cms/uploads/other' }), 'editor');
    expect(other.error.status).toBe(403);
    expect(audits.at(-1)).toMatchObject({ reason: 'route-not-allowed', route: 'cms/uploads/{container}' });
  });

  it('lets a key with Spotlight on reach the import list for each source, and refuses a name that is not one', async () => {
    const template = 'cms/ambassador/evidence/sources/{sourceModule}';
    // Pipeline off on purpose: the table still lets the key reach the route
    // for every source. The source's own switch is the handler's to ask for.
    const record = { capabilities: { ...defaultCapabilities(), 'admin.spotlight': true, 'admin.pipeline': false } };
    const { guard, audits } = setup({ record });
    for (const source of ['speaking', 'certifications', 'content']) {
      const result = await guard.requireRole(request({ method: 'GET', path: `cms/ambassador/evidence/sources/${source}` }), 'editor');
      expect(result.error, source).toBeNull();
    }
    expect(audits).toEqual([]);
    // A name that is not a source, and a source that is only picked from.
    for (const name of ['workshops', 'designs', 'labs', 'constructor', 'toString', '__proto__']) {
      const result = await guard.requireRole(request({ method: 'GET', path: `cms/ambassador/evidence/sources/${name}` }), 'editor');
      expect(result.error.status, name).toBe(403);
      expect(audits.at(-1), name).toMatchObject({ reason: 'route-not-allowed', route: template });
    }
    // The address itself never reaches a denial row.
    expect(JSON.stringify(audits)).not.toContain('workshops');
  });

  it('refuses the import list for every source when Spotlight is off, whatever the Pipeline switch says', async () => {
    const record = { capabilities: { ...defaultCapabilities(), 'admin.spotlight': false, 'admin.pipeline': true } };
    const { guard, audits } = setup({ record });
    for (const source of ['speaking', 'certifications', 'content']) {
      const result = await guard.requireRole(request({ method: 'GET', path: `cms/ambassador/evidence/sources/${source}` }), 'editor');
      expect(result.error.status, source).toBe(403);
      expect(audits.at(-1), source).toMatchObject({ reason: 'section-off', section: 'admin.spotlight' });
    }
    const filed = await guard.requireRole(request({ method: 'POST', path: 'cms/ambassador/evidence/import', body: { sourceModule: 'content', ids: ['x'] } }), 'editor');
    expect(filed.error.status).toBe(403);
    expect(audits.at(-1)).toMatchObject({ reason: 'section-off', section: 'admin.spotlight', route: 'cms/ambassador/evidence/import' });
  });

  it('refuses when the handler asks for more than the row grants', async () => {
    const { guard, audits } = setup();
    // cms/content is an editor row; a handler asking for publisher on it is refused.
    const result = await guard.requireRole(request({ method: 'GET', path: 'cms/content' }), 'publisher');
    expect(result.error.status).toBe(403);
    expect(audits[0]).toMatchObject({ reason: 'role', required: 'publisher', granted: 'editor' });
    // A viewer row satisfies a viewer handler, and a publisher row a publisher handler.
    expect((await guard.requireRole(request({ method: 'POST', path: 'getQueueSnapshot' }), 'viewer')).role).toBe('viewer');
    expect((await guard.requireRole(request({ method: 'GET', path: 'cms/doc-vault' }), 'publisher')).role).toBe('publisher');
  });

  it('applies the body rules and audits the field, never the value', async () => {
    const { guard, audits } = setup();
    const refused = await guard.requireRole(
      request({ method: 'POST', path: 'transitionContentStatus', body: { newStatus: 'published', contentId: 'c1' } }),
      'editor'
    );
    expect(refused.error.status).toBe(403);
    expect(audits[0]).toMatchObject({ reason: 'body-not-allowed', field: 'newStatus', route: 'transitionContentStatus' });
    expect(JSON.stringify(audits)).not.toContain('c1');
    const born = await guard.requireRole(
      request({ method: 'POST', path: 'createContentItem', body: { data: { contentStatus: 'published', title: 'secret title' } } }),
      'editor'
    );
    expect(born.error.status).toBe(403);
    expect(audits[1]).toMatchObject({ reason: 'body-not-allowed', field: 'data.contentStatus' });
    expect(JSON.stringify(audits)).not.toContain('secret title');
    const allowed = await guard.requireRole(
      request({ method: 'POST', path: 'transitionContentStatus', body: { newStatus: 'approved' } }),
      'editor'
    );
    expect(allowed.error).toBeNull();
  });

  it('acts as the Second Brain’s owner on its routes, and as koda everywhere else', async () => {
    const { guard } = setup();
    const brain = await guard.requireRole(request({ method: 'GET', path: 'cms/brain/items' }), 'editor');
    expect(brain.user).toMatchObject({ oid: 'owner-oid', sub: 'owner-oid', tid: 'owner-tid', actingFor: 'owner', preferred_username: 'koda (agent)', agent: 'koda' });
    const content = await guard.requireRole(request({ method: 'GET', path: 'cms/content' }), 'editor');
    expect(content.user.oid).toBe('agent:koda');
    expect(content.user.actingFor).toBeUndefined();
    expect(agentUserFor(matchPolicy('GET', 'cms/brain/status'), {}).oid).toBe('agent:koda');
  });

  it('passes the key guard’s own refusals through (wrong key, limit), telling the key guard the surface and route template for its own audit row', async () => {
    const limited = { status: 429, headers: { 'Retry-After': '7' }, body: '{}' };
    const { guard, agentGuard, audits } = setup({ agentError: limited });
    const result = await guard.requireRole(request({ method: 'GET', path: 'cms/drafts/draft-id-77' }), 'editor');
    expect(result.error).toBe(limited);
    // The wrapper writes nothing itself: the key guard wrote the row, with this context.
    expect(audits).toEqual([]);
    expect(agentGuard.authenticate).toHaveBeenCalledWith(expect.anything(), { surface: 'admin', method: 'GET', route: 'cms/drafts/{id}' });
    await guard.requireRole(request({ method: 'POST', path: 'publishContent' }), 'publisher');
    expect(agentGuard.authenticate).toHaveBeenLastCalledWith(expect.anything(), { surface: 'admin', method: 'POST', route: 'unlisted' });
  });

  it('never writes a concrete path into a denial row, only the template or unlisted', async () => {
    const record = { capabilities: { ...defaultCapabilities(), 'admin.brain': false } };
    const { guard, audits } = setup({ record });
    await guard.requireRole(request({ method: 'GET', path: 'cms/brain/items/note-id-42' }), 'editor');
    await guard.requireRole(request({ method: 'DELETE', path: 'cms/drafts/draft-id-77' }), 'editor');
    expect(audits.map((a) => a.route)).toEqual(['cms/brain/items/{id}', 'unlisted']);
    expect(JSON.stringify(audits)).not.toMatch(/note-id-42|draft-id-77/);
  });

  it('throws on an unknown role requirement, like the role guard does', async () => {
    const { guard } = setup();
    await expect(guard.requireRole(request(), 'publishor')).rejects.toThrow(/unknown role requirement/);
  });

  it('refuses a key on the user-only routes without a verifier round trip, and writes the denial row', async () => {
    const { guard, roleGuard, audits } = setup();
    const result = await guard.requireUser(request({ method: 'GET', path: 'getCurrentAdminStatus' }));
    expect(result.error.status).toBe(401);
    expect(roleGuard.requireUser).not.toHaveBeenCalled();
    expect(audits).toEqual([
      expect.objectContaining({ kind: 'agent-content-denial', surface: 'admin', reason: 'user-only-route', method: 'GET', route: 'unlisted' }),
    ]);
    await guard.requireUser(request({ key: null, token: 'a.b.c' }));
    expect(roleGuard.requireUser).toHaveBeenCalledTimes(1);
  });

  it('names the matched key on a user-only refusal, without counting it as a use', async () => {
    const { guard, agentGuard, audits } = setup();
    agentGuard.identify = vi.fn(async () => 'claude');
    await guard.requireUser(request({ method: 'GET', path: 'getCurrentAdminStatus' }));
    expect(audits).toEqual([expect.objectContaining({ reason: 'user-only-route', agent: 'claude' })]);
    expect(agentGuard.authenticate).not.toHaveBeenCalled();
    agentGuard.identify = vi.fn(async () => null);
    await guard.requireUser(request({ method: 'GET', path: 'getCurrentAdminStatus' }));
    // A key that matches no record stays on the first key's card, as documented.
    expect(audits[1].agent).toBe('koda');
  });

  it('keeps the role guard’s other members, such as clearCache', () => {
    const { guard, roleGuard } = setup();
    expect(guard.clearCache).toBe(roleGuard.clearCache);
  });
});

describe('describePolicy', () => {
  it('says that a source on the two import rows also needs the switch of the Page that owns it', () => {
    // Spotlight on, Pipeline off: the handlers refuse `content` on both rows,
    // so the list this key's tab shows must not present it as simply open.
    const sections = describePolicy({ capabilities: { 'admin.spotlight': true, 'admin.pipeline': false } });
    const spotlight = sections.find((s) => s.id === 'admin.spotlight');
    const pipelineLabel = sections.find((s) => s.id === 'admin.pipeline').label;
    const also = `sourceModule content also needs the switch ${pipelineLabel}`;
    expect(spotlight.routes).toContainEqual({
      method: 'GET',
      path: '/api/cms/ambassador/evidence/sources/{sourceModule}',
      limit: `sourceModule must be one of speaking, certifications, content; ${also}`,
    });
    expect(spotlight.routes).toContainEqual({ method: 'POST', path: '/api/cms/ambassador/evidence/import', limit: also });
    // Talks and certifications belong to Spotlight itself, so nothing more is said about them.
    for (const route of spotlight.routes) {
      expect(route.limit || '', route.path).not.toMatch(/(speaking|certifications) also needs/);
    }
    // The new route is listed under each switch with only that switch's sources.
    expect(spotlight.routes).toContainEqual({ method: 'GET', path: '/api/cms/records/{source}', limit: 'source must be one of speaking, certifications' });
    const pipeline = sections.find((s) => s.id === 'admin.pipeline');
    expect(pipeline.routes).toContainEqual({ method: 'GET', path: '/api/cms/records/{source}', limit: 'source must be one of content, designs' });
    const enhanced = sections.find((s) => s.id === 'admin.enhanced');
    expect(enhanced.routes).toContainEqual({ method: 'GET', path: '/api/cms/records/{source}', limit: 'source must be one of labs' });
    // A source that names no switch is on no line of the list: no switch opens it.
    expect(JSON.stringify(describePolicy({ capabilities: {} }))).not.toMatch(/recordings/);
    expect(JSON.stringify(describePolicy(EVERY_SWITCH_ON))).not.toMatch(/recordings/);
    // The table itself is unchanged by the description: `source` only describes.
    expect(matchPolicy('POST', 'cms/ambassador/evidence/import').source).toBe('sourceModule');
    expect(matchPolicy('GET', 'cms/content').source).toBeNull();
  });

  it('lists each section with its switch state and its routes, body limits included', () => {
    const sections = describePolicy({ capabilities: { 'admin.brain': false } });
    expect(sections.map((s) => s.id)).toEqual(ADMIN_SECTION_IDS);
    expect(sections.find((s) => s.id === 'admin.brain').on).toBe(false);
    expect(sections.find((s) => s.id === 'admin.pipeline').on).toBe(true);
    const pipeline = sections.find((s) => s.id === 'admin.pipeline');
    const enhanced = sections.find((s) => s.id === 'admin.enhanced');
    const spotlight = sections.find((s) => s.id === 'admin.spotlight');
    // The upload row is listed under both sections, each with its own containers.
    expect(pipeline.routes).toContainEqual({ method: 'POST', path: '/api/cms/uploads/{container}', limit: 'container must be one of content, blogs, covers' });
    expect(spotlight.routes).toContainEqual({ method: 'POST', path: '/api/cms/uploads/{container}', limit: 'container must be one of certifications, speakerevents' });
    // Archiving a book or a chapter takes it off the site, so the key may only restore (archived: false).
    expect(enhanced.routes).toContainEqual({ method: 'PATCH', path: '/api/cms/listen-and-learn/{platform}/{examCode}', limit: 'archived must not be true' });
    expect(enhanced.routes).toContainEqual({ method: 'PATCH', path: '/api/cms/listen-and-learn/{platform}/{examCode}/chapters/{chapterId}', limit: 'archived must not be true' });
    expect(pipeline.routes).toContainEqual({ method: 'POST', path: '/api/transitionContentStatus', limit: `newStatus must be one of ${TRANSITION_TARGETS_ALLOWED.join(', ')}` });
    expect(pipeline.routes).toContainEqual({ method: 'POST', path: '/api/createContentItem', limit: 'data.contentStatus must not be published or published_blog or published_news or published_both or archived; data.Live must not be true; data.Status must not be Live or live or Published or published' });
    expect(pipeline.routes).toContainEqual({ method: 'GET', path: '/api/cms/content' });
    expect(sections.reduce((n, s) => n + s.routes.length, 0)).toBeGreaterThanOrEqual(POLICY.length);
  });
});

describe('the Cloudflare switches (#1905)', () => {
  const NETWORK = agentKeyById('claude-network');
  const networkRecord = (capabilities) => ({ id: NETWORK.recordId, ...(capabilities ? { capabilities } : {}) });

  it('lets a fresh Claude Network Guy key read the Networking page and change nothing', async () => {
    const { guard, audits } = setup({ record: networkRecord(), user: agentUserOf(NETWORK) });
    for (const path of ['cms/cloudflare/status', 'cms/cloudflare/settings', 'cms/cloudflare/dns', 'cms/cloudflare/rulesets', 'cms/cloudflare/rulesets/phases/http_request_dynamic_redirect']) {
      const read = await guard.requireRole(request({ path }), 'editor');
      expect(read.error, path).toBeNull();
      expect(read.user).toMatchObject({ agent: 'claude-network', preferred_username: 'claude-network (agent)' });
    }
    for (const [method, path] of [
      ['PATCH', 'cms/cloudflare/settings/always_use_https'],
      ['POST', 'cms/cloudflare/purge'],
      ['POST', 'cms/cloudflare/dns'],
      ['PATCH', 'cms/cloudflare/dns/00000000000000000000000000000001'],
      ['PUT', 'cms/cloudflare/rulesets/phases/http_request_dynamic_redirect'],
    ]) {
      const write = await guard.requireRole(request({ method, path, body: {} }), 'super_admin');
      expect(write.error.status, `${method} ${path}`).toBe(403);
    }
    expect(audits.map((row) => row.reason)).toEqual(Array(5).fill('section-off'));
    expect(audits.every((row) => row.agent === 'claude-network')).toBe(true);
    // Nothing else on the site opens for it.
    const drafts = await guard.requireRole(request({ path: 'cms/drafts' }), 'editor');
    expect(drafts.error.status).toBe(403);
  });

  it('lets a change through as super_admin once its own switch is on, and only that kind of change', async () => {
    const record = networkRecord({ 'admin.cloudflare': true, 'admin.cloudflare.dns': true });
    const { guard } = setup({ record, user: agentUserOf(NETWORK) });
    const dns = await guard.requireRole(request({ method: 'POST', path: 'cms/cloudflare/dns', body: {} }), 'super_admin');
    expect(dns.error).toBeNull();
    expect(dns.role).toBe('super_admin');
    const rules = await guard.requireRole(request({ method: 'PUT', path: 'cms/cloudflare/rulesets/phases/x', body: {} }), 'super_admin');
    expect(rules.error.status).toBe(403);
  });

  it('keeps every Cloudflare switch off for Koda’s record unless the owner turns one on', async () => {
    const { guard, audits } = setup();
    const read = await guard.requireRole(request({ path: 'cms/cloudflare/status' }), 'editor');
    expect(read.error.status).toBe(403);
    expect(audits[0]).toMatchObject({ agent: 'koda', reason: 'section-off', section: 'admin.cloudflare' });
  });

  it('applies the same switches whichever zone the query names (#1911)', async () => {
    const record = networkRecord({ 'admin.cloudflare': true, 'admin.cloudflare.dns': true });
    const { guard } = setup({ record, user: agentUserOf(NETWORK) });
    const lab = 'zone=hybridcloudinsights.com';
    expect(apiPathOf({ url: `https://h/api/cms/cloudflare/dns?${lab}` })).toBe('cms/cloudflare/dns');
    const read = await guard.requireRole(request({ path: `cms/cloudflare/status?${lab}` }), 'editor');
    expect(read.error).toBeNull();
    const dns = await guard.requireRole(request({ method: 'POST', path: `cms/cloudflare/dns?${lab}`, body: {} }), 'super_admin');
    expect(dns.error).toBeNull();
    const rules = await guard.requireRole(request({ method: 'PUT', path: `cms/cloudflare/rulesets/phases/http_ratelimit?${lab}`, body: {} }), 'super_admin');
    expect(rules.error.status).toBe(403);
    const settings = await guard.requireRole(request({ method: 'PATCH', path: `cms/cloudflare/settings/brotli?${lab}`, body: {} }), 'super_admin');
    expect(settings.error.status).toBe(403);
  });

  it('never matches a DELETE on a Cloudflare route', () => {
    for (const path of ['cms/cloudflare/dns/00000000000000000000000000000001', 'cms/cloudflare/rulesets/phases/x', 'cms/cloudflare/settings/ssl']) {
      expect(matchPolicy('DELETE', path)).toBeNull();
    }
  });
});
