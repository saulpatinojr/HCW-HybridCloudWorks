/**
 * agent-content/admin-access.js — the admin routes Koda's key may call, and
 * the guard wrapper that lets it (ADR 0038).
 *
 * ADR 0037 kept Koda's key out of every `/api/cms/*` route on purpose: the
 * key passed nothing that called `requireRole`. The owner's instruction of
 * 2026-11-01 widened Koda's job from "write drafts" to "work the Pipeline,
 * Enhanced, Spotlight and Second Brain sections and read Platform health and
 * integrations", creating and reviewing but never deleting. Mirroring a
 * hundred routes under /api/agent-content/v1 would have been a second copy
 * of every handler, so the key is instead accepted by the admin role guard
 * itself, through `withAgentAccess`, and only for the routes in `POLICY`.
 *
 * The same table serves every agent key the site holds (agent-keys.js):
 * each key's own record decides which of its sections are open, and the key
 * acts as its own agent (`<id> (agent)`). Koda's key is the first.
 *
 * The rules, all enforced here and tested in admin-access.test.js:
 *
 *   - A DELETE is never allowed, whatever the route. A POST or PUT that
 *     deletes or trashes (deleteContentItem, softDeleteLivePage, the
 *     doc-vault DELETE) is simply not in the table.
 *   - Publishing stays a human act (ADR 0037): publishContent,
 *     saveContentSchedule, unscheduleContent, unpublishContentToInspected,
 *     the slug and rehost writes, and the podcast publish are not listed, and
 *     a `transitionContentStatus` to `published` or `archived`, an
 *     `enqueueJob` of `publish-content`, and a `createContentItem` asking to
 *     be born published are refused by the body rules below.
 *   - Settings writes, secrets, credentials, admins, AI routing, MCP, the
 *     lab agent registry, the Coder token and every Amplify route are not
 *     listed: the owner named the sections Koda works in, and those are not
 *     among them. Platform Settings may be read (owner request 2026-11-10,
 *     "all platform items"), never written: its autoposting settings decide
 *     what is published. The one settings write listed is Cloudflare's
 *     (PATCH cms/cloudflare/settings/{settingId}, #1905), behind its own
 *     switch, and the Cloudflare handler refuses an agent key the settings
 *     only the owner changes (cloudflare/protected.js OWNER_ONLY_SETTINGS).
 *   - Each route belongs to a section switch on each key's own tab
 *     (keys.js CAPABILITIES, the `admin.*` ids), read from that key's own
 *     record. A section that is off refuses its routes with 403 and an
 *     audit row, like a capability.
 *   - Each key acts as its own agent (`<id> (agent)`, so `koda (agent)` for
 *     Koda's) everywhere except the Second Brain, which is the owner's
 *     private workspace partitioned by the owner's object id: there the key
 *     acts as the owner (`asOwner`), so the notes it writes land in the
 *     owner's partition. Audit rows still say which key did it.
 *   - The role each route requires is the role the policy grants: `editor`
 *     for nearly everything, `publisher` for the Doc Vault (whose reads
 *     already need it) and for acknowledging or resolving a workflow alert
 *     (whose handler needs it), `super_admin` for the Cloudflare changes
 *     only (#1905, each behind its own switch), and `viewer` for the health
 *     reads. A route whose
 *     handler asks for more than the grant is refused with 403.
 *
 * Every refusal of a presented key is an `admin_audit_logs` row of kind
 * agent-content-denial with `surface: 'admin'`, the reason
 * (`route-not-allowed`, `section-off`, `role`, `body-not-allowed`,
 * `body-unreadable`, `user-only-route`, `no-agent`, or the key guard's own
 * `wrong-key`, `revoked-key`, `no-key`, `ambiguous-key`, `rate-limited`), the method and the route as the
 * policy spells it (the template, or `unlisted`), and never the key, the
 * body or the concrete path, whose segments can be document ids.
 */
import { CAPABILITIES, capabilitySwitches, defaultCapabilities } from './keys.js';
import { createKeyAwareGuard } from './admin-key-guard.js';
import { IMPORT_SOURCE_IDS, RECORD_SOURCES, agentSectionOf } from '../record-sources/sources.js';

export { agentUserFor, checkBodyRule } from './admin-key-guard.js';

/** The section switches, in the order each key's own tab shows them. */
export const ADMIN_SECTION_IDS = Object.freeze(
  CAPABILITIES.filter((capability) => capability.id.startsWith('admin.')).map((capability) => capability.id)
);

/**
 * Status values a transition may move content to on Koda's behalf. `published`
 * and `archived` are a publisher's act through their own routes.
 */
export const TRANSITION_TARGETS_ALLOWED = Object.freeze(['approved', 'editing', 'forge_ready', 'rejected']);

/**
 * Job types Koda may enqueue: the ones that produce or inspect content, never
 * the one that publishes it. `fetch-rss-feeds` is the Telegram bot's `/rss`
 * (owner request 2026-11-10: Koda can do what the bot can, publishing aside).
 */
export const JOB_TYPES_ALLOWED = Object.freeze([
  'forge-article',
  'forge-from-url',
  'batch-inspect',
  'sync-blog-source',
  'generate-listen-and-learn',
  'fetch-rss-feeds',
]);

/**
 * What Koda may do to a workflow alert: the Telegram bot's `/ack` and
 * `/resolve`, and reopening one. Spelled out rather than imported, so an
 * action added to ops-health.js later (a delete, say) is refused until it is
 * listed here on purpose.
 */
export const WORKFLOW_ALERT_ACTIONS_ALLOWED = Object.freeze(['acknowledge', 'resolve', 'reopen']);

/**
 * Statuses a new content item may not be created in by the key. The three
 * `published_*` names are the older spellings the create handler still
 * stores as given and the public reads still count as published
 * (`lib/cms/content-update-validation.js` STATUS_ALIASES, `lib/public-reads.js`).
 */
export const CREATE_STATUSES_REFUSED = Object.freeze([
  'published',
  'published_blog',
  'published_news',
  'published_both',
  'archived',
]);

/** The legacy `Status` spellings that mean live or published; a create may not carry one. */
export const LEGACY_LIVE_STATUSES = Object.freeze(['Live', 'live', 'Published', 'published']);

const P = 'admin.pipeline';
const E = 'admin.enhanced';
const B = 'admin.brain';
const S = 'admin.spotlight';
const H = 'admin.platform';
const CF = 'admin.cloudflare';
const CF_SETTINGS = 'admin.cloudflare.settings';
const CF_DNS = 'admin.cloudflare.dns';
const CF_RULES = 'admin.cloudflare.rules';

/**
 * The record sources an agent key can be let into: the ones that name a
 * switch (record-sources/sources.js agentSectionOf). A source that names
 * none is in no map below, so the table treats its name like any name that
 * is not a source: it opens nothing, whatever a key's switches say.
 */
const KEYED_RECORD_SOURCES = Object.freeze(RECORD_SOURCES.filter((source) => agentSectionOf(source.id)));

/**
 * The switch that opens each of those sources, by source id, and those
 * switches once each. Read from the list of sources, so a source added
 * there is opened here by the switch it names and no other.
 */
const RECORD_SOURCE_SECTIONS = Object.freeze(
  Object.fromEntries(KEYED_RECORD_SOURCES.map((source) => [source.id, agentSectionOf(source.id)]))
);
const RECORD_SECTIONS = Object.freeze([...new Set(Object.values(RECORD_SOURCE_SECTIONS))]);

/**
 * The sources the evidence import can file from, of those a key can be let
 * into. The two import routes take one of these names; a source that is
 * only picked from (the built-in designs, the labs) is not one, so those
 * routes stay closed to its name as they are to any name that is not a
 * source.
 */
const KEYED_IMPORT_SOURCES = Object.freeze(
  KEYED_RECORD_SOURCES.filter((source) => IMPORT_SOURCE_IDS.includes(source.id))
);

/**
 * Those source names, each opened by Spotlight: the map for a Spotlight
 * route that takes a source name in its address. A name that is not an
 * import source opens nothing.
 *
 * It names Spotlight for every source on purpose. A `segments` map REPLACES
 * the row's switch with the one it names; it cannot ask for two switches at
 * once. Naming each source's own switch here would let a key with Spotlight
 * off into a Spotlight route. So the table keeps Spotlight, and the route's
 * handler asks for the source's own switch as well
 * (record-sources/agent-access.js).
 */
const SPOTLIGHT_SOURCE_SECTIONS = Object.freeze(
  Object.fromEntries(KEYED_IMPORT_SOURCES.map((source) => [source.id, S]))
);

/**
 * One row per method and route template. `sections` is the switch (or
 * switches, any of which) that opens the route; `role` the role the key acts
 * with there (editor when unsaid); `asOwner` makes the key act as the Second
 * Brain's owner; `body` names a JSON field and the values it may (or may not)
 * carry. `source` names the address segment or body field that carries a
 * record source's name on a route whose handler also asks for that source's
 * own switch; the table does not enforce it, it only describes it.
 *
 * Templates use the registrations' own spelling (`{id}`, `{*blobPath}`), so
 * admin-access-registry.test.js can hold every row to a registered route.
 */
export const POLICY = Object.freeze(
  [
    // Pipeline: Review queue, Editor and Live pages, with New content and
    // Drafts (in the menu under Creative since 2026-12-30).
    ['GET', 'cms/content', P],
    ['GET', 'cms/content/item', P],
    ['POST', 'cms/content/item', P],
    ['GET', 'cms/content/{id}/versions', P],
    ['GET', 'cms/content/{id}/versions/{versionId}', P],
    ['GET', 'cms/content/rehost-images', P],
    ['GET', 'cms/drafts', P],
    ['POST', 'cms/drafts', P],
    ['POST', 'cms/drafts/from-markdown', P],
    ['GET', 'cms/drafts/{id}', P],
    ['PUT', 'cms/drafts/{id}', P],
    ['POST', 'cms/drafts/{id}/send-to-review', P],
    ['POST', 'cms/drafts/{id}/back-to-drafts', P],
    // content-create.js reads the item from `body.data`, so the rules look there.
    [
      'POST',
      'createContentItem',
      P,
      {
        body: [
          { field: 'data.contentStatus', refuse: CREATE_STATUSES_REFUSED },
          { field: 'data.Live', refuse: [true] },
          { field: 'data.Status', refuse: LEGACY_LIVE_STATUSES },
        ],
      },
    ],
    ['POST', 'updateContentItem', P],
    ['PATCH', 'updateContentItem', P],
    ['POST', 'saveEditorDraft', P],
    ['POST', 'saveContentImageOrder', P],
    ['POST', 'transitionContentStatus', P, { body: { field: 'newStatus', allow: TRANSITION_TARGETS_ALLOWED } }],
    ['POST', 'generateArticleDraft', P],
    ['POST', 'generateReviewHeroImage', P],
    ['POST', 'generatePreviewImages', P],
    ['POST', 'triggerAiImageGeneration', P],
    ['POST', 'generateSocialCaption', P],
    ['POST', 'enqueueJob', P, { body: { field: 'type', allow: JOB_TYPES_ALLOWED } }],
    // Also under Platform: a job's state and the review queue are what the
    // Telegram bot's /status and /queue answer from, so the Platform switch
    // alone is enough to follow a run it started (owner request 2026-11-10).
    ['GET', 'getJob', [P, H]],
    ['POST', 'getJob', [P, H]],
    ['POST', 'getQueueSnapshot', [P, H], { role: 'viewer' }],
    ['POST', 'getPublishSnapshot', P, { role: 'viewer' }],
    ['POST', 'getDecisionCenter', P, { role: 'viewer' }],
    ['POST', 'getAdminDashboardSnapshot', P, { role: 'viewer' }],
    // What the editor reads to fill its pickers, and the images an article can
    // use. Not cms/config/{collection}: its only collections are the AI
    // providers and the MCP servers, which stay closed.
    ['GET', 'cms/settings', P],
    ['GET', 'cms/images', P],
    ['GET', 'cms/images/folders', P],
    ['GET', 'cms/images/{id}/usage', P],
    ['GET', 'cms/images/curated/{id}', P],
    // One registered route, five containers: which switch opens it depends
    // on the container asked for, so a key with only Spotlight on cannot
    // write article images and the reverse (Copilot review, 2026-11-01).
    [
      'POST',
      'cms/uploads/{container}',
      [P, S],
      { segments: { container: { content: P, blogs: P, covers: P, certifications: S, speakerevents: S } } },
    ],

    // Enhanced: Listen & Learn and Labs (read), with the Blogs page's sources
    // (in the menu under Creative since 2026-12-30). Frameworks and Coder
    // Corner are content, so the Pipeline routes above open those.
    ['GET', 'cms/listen-and-learn', E],
    ['POST', 'cms/listen-and-learn', E],
    ['GET', 'cms/listen-and-learn/speech-options', E],
    ['POST', 'cms/listen-and-learn/estimate', E],
    ['POST', 'cms/listen-and-learn/source-episode', E],
    ['GET', 'cms/listen-and-learn/{platform}/{examCode}', E],
    ['PATCH', 'cms/listen-and-learn/{platform}/{examCode}', E, { body: { field: 'archived', refuse: [true] } }],
    ['POST', 'cms/listen-and-learn/{platform}/{examCode}/chapters', E],
    ['PATCH', 'cms/listen-and-learn/{platform}/{examCode}/chapters', E],
    [
      'PATCH',
      'cms/listen-and-learn/{platform}/{examCode}/chapters/{chapterId}',
      E,
      { body: { field: 'archived', refuse: [true] } },
    ],
    ['POST', 'cms/listen-and-learn/{platform}/{examCode}/chapters/{chapterId}/regenerate', E],
    ['GET', 'getLabsSnapshot', E, { role: 'viewer' }],
    ['POST', 'getLabsSnapshot', E, { role: 'viewer' }],
    ['GET', 'getLabJob', E, { role: 'viewer' }],
    ['POST', 'getLabJob', E, { role: 'viewer' }],
    ['GET', 'cms/labs/starts', E],
    ['GET', 'cms/labs/coder-automation', E],
    ['GET', 'cms/blog-sources', E],
    ['POST', 'cms/blog-sources', E],
    ['PUT', 'cms/blog-sources/{id}', E],

    // Creative: the Second Brain only, as the owner.
    ['GET', 'cms/brain/status', B, { asOwner: true }],
    ['GET', 'cms/brain/items', B, { asOwner: true }],
    ['POST', 'cms/brain/items', B, { asOwner: true }],
    ['GET', 'cms/brain/items/{id}', B, { asOwner: true }],
    ['GET', 'cms/brain/history/{id}', B, { asOwner: true }],
    ['POST', 'cms/brain/search', B, { asOwner: true }],
    ['GET', 'cms/brain/graph', B, { asOwner: true }],
    ['POST', 'cms/brain/draft/{id}', B, { asOwner: true }],
    ['GET', 'cms/brain/context', B, { asOwner: true }],
    ['POST', 'cms/brain/ask', B, { asOwner: true }],

    // Spotlight: Speaking, Certifications, Ambassador, Doc Vault.
    ['GET', 'cms/speakerevents', S],
    ['POST', 'upsertSpeakerEvent', S],
    ['GET', 'cms/certifications', S],
    ['POST', 'cms/certifications', S],
    ['PATCH', 'cms/certifications/{id}', S],
    ['GET', 'cms/ambassador/applications', S],
    ['POST', 'cms/ambassador/applications', S],
    ['PATCH', 'cms/ambassador/applications/{id}', S],
    ['GET', 'cms/ambassador/evidence', S],
    ['POST', 'cms/ambassador/evidence', S],
    ['PATCH', 'cms/ambassador/evidence/{id}', S],
    // These two take a source name: the list in its address, the import in
    // its body. The table asks for Spotlight and, for the list, a name that
    // is a record source. Each handler then asks for the switch of the Page
    // that owns the source as well, read from the key's own record
    // (record-sources/agent-access.js): the table cannot ask for two
    // switches at once, and it does not read a name out of a body.
    // `source` names where the source name travels, so the list each key's
    // tab shows (describePolicy) says that second switch too.
    ['POST', 'cms/ambassador/evidence/import', S, { source: 'sourceModule' }],
    ['GET', 'cms/ambassador/evidence/sources/{sourceModule}', S, { source: 'sourceModule', segments: { sourceModule: SPOTLIGHT_SOURCE_SECTIONS } }],
    ['GET', 'cms/ambassador/files/{container}/{*blobPath}', S],
    ['GET', 'cms/ambassador/programs', S],
    ['GET', 'cms/ambassador/readiness/{programId}', S],
    ['GET', 'cms/doc-vault', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault/upload', S, { role: 'publisher' }],
    ['GET', 'cms/doc-vault/files', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault/files', S, { role: 'publisher' }],
    ['GET', 'cms/doc-vault/{id}', S, { role: 'publisher' }],
    ['PUT', 'cms/doc-vault/{id}', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault/{id}/untrash', S, { role: 'publisher' }],
    ['GET', 'cms/doc-vault/{id}/versions/{version}', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault/{id}/restore-version', S, { role: 'publisher' }],
    ['GET', 'cms/doc-vault/{id}/attachments', S, { role: 'publisher' }],
    ['POST', 'cms/doc-vault/{id}/attachments', S, { role: 'publisher' }],
    ['GET', 'cms/doc-vault/{id}/attachments/{attachmentId}', S, { role: 'publisher' }],

    // Record sources (#1951): the one route a Page uses to list another
    // Page's records for a pull-down or a search. One registered route, one
    // switch per source: a key lists a source only when the switch for the
    // Page that owns those records is on. A name that is not on the list
    // opens nothing, and neither does a source that names no switch (the
    // stored recordings name none, so this route refuses them to every key).
    ['GET', 'cms/records/{source}', RECORD_SECTIONS, { segments: { source: RECORD_SOURCE_SECTIONS } }],

    // Platform: every page under the Platform menu and the alerting around it
    // (owner request 2026-11-10, widening ADR 0038's "health and
    // integrations, read"). Reads of Health, Integrations, Cost, Search
    // Insights and Platform Settings; one connection test and one Search
    // Insights run; the alert log (what was sent to the owner's phone); the
    // calendar alerts; and acknowledging, resolving or reopening a workflow
    // alert, as the Telegram bot's /ack and /resolve do. getJob and
    // getQueueSnapshot (above) cross section lines on purpose: with only
    // Platform on, Koda can read any job a run of its own or another
    // section's queued. Still closed: every
    // settings write (Platform Settings decides autoposting, which publishes),
    // keys and secrets, sending an alert to the owner's phone again (a
    // person's choice, cms/alerts/resend), and every delete.
    ['GET', 'cms/health/probe-results', H, { role: 'viewer' }],
    ['POST', 'getOpsHealthSnapshot', H, { role: 'viewer' }],
    ['GET', 'cms/integration-status', H],
    ['GET', 'cms/streamyard/status', H],
    ['POST', 'connectionProbe', H],
    // The Cost page's reads (ADR 0039): what the platform costs, the
    // subscriptions ledger and its settings. The writes stay closed.
    ['GET', 'cms/cost/summary', H],
    ['GET', 'cms/cost/services', H],
    ['GET', 'cms/cost/settings', H],
    ['GET', 'cms/search-console', H],
    // Queues one run; the run keeps its own lease and the daily budget of
    // Google inspections (lib/search-console/lease.js), so a press by Koda is
    // held to the same rules as a person's.
    ['POST', 'cms/search-console/run', H],
    // Editor, as the route asks: the log keeps the reminders sheet's notices.
    ['GET', 'cms/alerts/recent', H],
    ['GET', 'cms/calendar-alerts', H],
    ['GET', 'cms/platform-settings/history', H],
    ['GET', 'cms/platform-settings/{setting}', H],
    // The handler asks for publisher; the action is held to the three above.
    ['POST', 'updateWorkflowAlert', H, { role: 'publisher', body: { field: 'action', allow: WORKFLOW_ALERT_ACTIONS_ALLOWED } }],
    ['PATCH', 'updateWorkflowAlert', H, { role: 'publisher', body: { field: 'action', allow: WORKFLOW_ALERT_ACTIONS_ALLOWED } }],

    // Cloudflare (#1905): the Networking page, for both managed zones (the
    // site's and, since #1911, the lab zone, named by the route's `?zone=`,
    // which the path match ignores): the same four switches cover both. One
    // switch reads; each kind of change is its own switch. The changes act
    // as super_admin, the role the routes ask of a person, because a change
    // there reaches every visitor at once; the switches, the protected list
    // (cloudflare/protected.js) and the missing delete are what hold a key
    // in. Each change is an audit row and a message to the owner's phone.
    ['GET', 'cms/cloudflare/status', CF],
    ['GET', 'cms/cloudflare/settings', CF],
    ['GET', 'cms/cloudflare/dns', CF],
    ['GET', 'cms/cloudflare/rulesets', CF],
    ['GET', 'cms/cloudflare/rulesets/phases/{phase}', CF],
    ['PATCH', 'cms/cloudflare/settings/{settingId}', CF_SETTINGS, { role: 'super_admin' }],
    ['POST', 'cms/cloudflare/purge', CF_SETTINGS, { role: 'super_admin' }],
    ['POST', 'cms/cloudflare/dns', CF_DNS, { role: 'super_admin' }],
    ['PATCH', 'cms/cloudflare/dns/{recordId}', CF_DNS, { role: 'super_admin' }],
    ['PUT', 'cms/cloudflare/rulesets/phases/{phase}', CF_RULES, { role: 'super_admin' }],
  ].map(([method, route, sections, options = {}]) =>
    Object.freeze({
      method,
      route,
      sections: Object.freeze(Array.isArray(sections) ? sections : [sections]),
      role: options.role || 'editor',
      asOwner: Boolean(options.asOwner),
      source: options.source || null,
      body: options.body ? Object.freeze((Array.isArray(options.body) ? options.body : [options.body]).map((rule) => Object.freeze({ ...rule }))) : null,
      segments: options.segments
        ? Object.freeze(Object.fromEntries(Object.entries(options.segments).map(([name, map]) => [name, Object.freeze({ ...map })])))
        : null,
      pattern: templateToPattern(route),
    })
  )
);

/** A route template as a case-insensitive regular expression over the path after `/api/`. */
export function templateToPattern(template) {
  const source = template
    .split('/')
    .map((segment) => {
      if (/^\{\*[^}]+\}$/.test(segment)) return '.+';
      if (/^\{[^}]+\}$/.test(segment)) return '[^/]+';
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return new RegExp(`^${source}$`, 'i');
}

/** The path after `/api/`, from the request's URL, without a query string or trailing slash. */
export function apiPathOf(request) {
  // A URL that does not parse, or a path with malformed percent-encoding
  // (`/api/cms/drafts/%ZZ`), is no route: '' matches nothing and the request
  // gets the audited 403, never a throw past the key check.
  let decoded;
  try {
    decoded = decodeURIComponent(new URL(request?.url || '', 'http://request.local').pathname);
  } catch {
    return '';
  }
  return decoded
    .replace(/^\/+/, '')
    .replace(/^api\//i, '')
    .replace(/\/+$/, '');
}

/** The first policy row for this method and path, or null. A DELETE never matches. */
export function matchPolicy(method, path) {
  const verb = String(method || '').toUpperCase();
  if (verb === 'DELETE' || !path) return null;
  return POLICY.find((row) => row.method === verb && row.pattern.test(path)) || null;
}

/**
 * The sections that can open this row for this concrete path. Most rows
 * answer with their own sections; a row with `segments` narrows them by a
 * path segment (the upload container), and a value the map does not know
 * opens nothing.
 */
export function sectionsFor(row, path = '') {
  if (!row.segments) return row.sections;
  const templateParts = row.route.split('/');
  const pathParts = String(path || '').split('/');
  const sections = [];
  for (const [name, map] of Object.entries(row.segments)) {
    const index = templateParts.indexOf(`{${name}}`);
    const value = index === -1 ? undefined : pathParts[index];
    const section = Object.hasOwn(map, value) ? map[value] : null;
    if (!section) return [];
    sections.push(section);
  }
  return sections;
}

/**
 * A key record's switches, filled with the defaults of the key it belongs
 * to (keys.js capabilitySwitches): a switch Koda's record never stored is
 * on, one a later key's record never stored is off. With no record, the
 * switches a new key of `agentId` would get (Koda's when absent).
 */
const switchesOf = (record, agentId) => (record ? capabilitySwitches(record) : defaultCapabilities(agentId));

/** Which of the sections that open this row for this path the record has on, or null when none is. */
export function openSection(row, record, path = '') {
  const switches = switchesOf(record);
  return sectionsFor(row, path).find((section) => switches[section] === true) || null;
}

/** The policy as the status route and each agent key's tab show it: one line per row, grouped by section. */
export function describePolicy(record = null, agentId = undefined) {
  const switches = switchesOf(record, agentId);
  return ADMIN_SECTION_IDS.map((section) => {
    const capability = CAPABILITIES.find((entry) => entry.id === section);
    return {
      id: section,
      label: capability?.label || section,
      on: switches[section] === true,
      routes: POLICY.filter((row) => row.sections.includes(section)).map((row) => {
        const limits = [
          ...(row.body ? row.body.map(bodyLimitText) : []),
          ...(row.segments ? Object.entries(row.segments).map(([name, map]) => segmentLimitText(name, map, section)) : []),
          ...(row.source ? sourceLimitTexts(row.source, section) : []),
        ];
        return {
          method: row.method,
          path: `/api/${row.route}`,
          ...(limits.length ? { limit: limits.join('; ') } : {}),
        };
      }),
    };
  });
}

function segmentLimitText(name, map, section) {
  const values = Object.entries(map).filter(([, opens]) => opens === section).map(([value]) => value);
  return `${name} must be one of ${values.join(', ')}`;
}

/**
 * What a route that takes a record source's name asks beyond its own
 * switch: one sentence per source that belongs to another Page, naming the
 * switch its handler asks for as well. Said whatever the key's switches are,
 * so the list never shows a source as open when the handler would refuse it.
 */
function sourceLimitTexts(field, section) {
  return KEYED_IMPORT_SOURCES.filter((source) => source.agentSection !== section).map((source) => {
    const also = CAPABILITIES.find((entry) => entry.id === source.agentSection)?.label || source.agentSection;
    return `${field} ${source.id} also needs the switch ${also}`;
  });
}

function bodyLimitText(body) {
  if (body.allow) return `${body.field} must be one of ${body.allow.join(', ')}`;
  return `${body.field} must not be ${body.refuse.join(' or ')}`;
}

/**
 * Wrap the admin role guard so a request that presents a site key takes the
 * key path (authenticate, then the policy), and every other request takes
 * the role guard's own path unchanged.
 *
 * @param {{ requireRole: Function, requireUser: Function }} roleGuard
 * @param {object} deps
 * @param {{ authenticate: (request: object) => Promise<{record: object|null, user: object|null, error: object|null}> }} deps.agentGuard
 * @param {(entry: object) => unknown} [deps.auditDenial] the denial sink; never awaited, must not throw synchronously
 * @param {NodeJS.ProcessEnv} [deps.env]
 */
export function withAgentAccess(roleGuard, deps) {
  return createKeyAwareGuard(roleGuard, deps, { apiPathOf, matchPolicy, sectionsFor, openSection });
}
