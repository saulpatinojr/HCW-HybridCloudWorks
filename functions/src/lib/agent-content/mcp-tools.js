/**
 * agent-content/mcp-tools.js — the tools the MCP route offers (ADR 0049), and
 * how a tool call becomes a call to the matching /api/agent-content/v1/
 * route handler and back. The protocol itself is in mcp.js.
 */
import { enabledCapabilities } from './keys.js';

export const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const DRAFT_FIELD_PROPERTIES = Object.freeze({
  title: { type: 'string', description: 'The article title. Required.' },
  subtitle: { type: 'string' },
  date: { type: 'string', description: 'The article date, YYYY-MM-DD.' },
  track: { type: 'string' },
  part: { type: 'string' },
  tags: { type: 'array', items: { type: 'string' } },
  reading: { type: ['number', 'string'], description: 'Reading time in minutes.' },
  body: { type: 'string', description: 'The article body in Markdown.' },
  kind: { type: 'string', description: 'A kind id from the site taxonomy.' },
  ideaOrigin: { type: 'string', description: 'An idea origin id from the site taxonomy.' },
  topic: { type: 'string', description: 'The address topic; an empty string clears it.' },
});

const FIELDS_SCHEMA = Object.freeze({
  type: 'object',
  description: 'The draft fields. Only these names are accepted.',
  properties: DRAFT_FIELD_PROPERTIES,
  required: ['title'],
  additionalProperties: false,
});

const ID = Object.freeze({ type: 'string', description: 'The draft id, from list_drafts or create_draft.' });
const ETAG = Object.freeze({ type: 'string', description: 'The etag from the latest read of this draft.' });
const CONTENT_ID = Object.freeze({
  type: 'string',
  description: 'The post id: a draft id, or an id from list_calendar.',
});

const objectSchema = (properties = {}, required = []) =>
  Object.freeze({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

/**
 * The tools: name, the handler it calls, the capability it needs (null for
 * the status call, which every key may make), the route's HTTP method, how
 * the arguments become the route's path parameters and body, and the schema
 * Claude reads. The order and the capabilities are handlers.js ENDPOINTS',
 * one tool per route.
 */
export const TOOLS = Object.freeze([
  {
    name: 'get_status',
    title: 'Who am I and what may I do',
    action: 'status',
    method: 'GET',
    capability: null,
    readOnly: true,
    description:
      'Which agent key this is, which switches are on, the limits, and the routes. Call this first.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'list_drafts',
    title: 'List drafts',
    action: 'listDrafts',
    method: 'GET',
    capability: 'drafts.read',
    readOnly: true,
    description: 'The drafts on the desk, newest first: id, title, stage, etag and links.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'get_draft',
    title: 'Read a draft',
    action: 'getDraft',
    method: 'GET',
    capability: 'drafts.read',
    readOnly: true,
    description: 'One draft with all its fields and its current etag.',
    inputSchema: objectSchema({ id: ID }, ['id']),
    toRequest: ({ id }) => ({ params: { id } }),
  },
  {
    name: 'create_draft',
    title: 'Create a draft',
    action: 'createDraft',
    method: 'POST',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Create a new draft on the desk from fields. It stays a draft: the owner reviews and publishes on the site.',
    inputSchema: objectSchema({ fields: FIELDS_SCHEMA }, ['fields']),
    toRequest: ({ fields }) => ({ body: { fields } }),
  },
  {
    name: 'create_draft_from_markdown',
    title: 'Create a draft from a Markdown file',
    action: 'createDraftFromMarkdown',
    method: 'POST',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Create a draft from the whole text of a Markdown file, front matter included (title, subtitle, date, tags and the rest).',
    inputSchema: objectSchema(
      { markdown: { type: 'string', description: 'The whole file, front matter included.' } },
      ['markdown'],
    ),
    toRequest: ({ markdown }) => ({ body: { markdown } }),
  },
  {
    name: 'save_draft',
    title: 'Save a draft',
    action: 'saveDraft',
    method: 'PUT',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Replace a draft\'s fields. Needs the etag from the latest read; a stale etag is refused with the current draft.',
    inputSchema: objectSchema({ id: ID, etag: ETAG, fields: FIELDS_SCHEMA }, ['id', 'etag', 'fields']),
    toRequest: ({ id, etag, fields }) => ({ params: { id }, body: { etag, fields } }),
  },
  {
    name: 'send_to_review',
    title: 'Send a draft to review',
    action: 'sendToReview',
    method: 'POST',
    capability: 'drafts.review',
    readOnly: false,
    description: 'Move a draft to In Review for the owner. It is not published.',
    inputSchema: objectSchema({ id: ID, etag: ETAG }, ['id', 'etag']),
    toRequest: ({ id, etag }) => ({ params: { id }, body: { etag } }),
  },
  {
    name: 'back_to_drafts',
    title: 'Move an article back to Drafts',
    action: 'backToDrafts',
    method: 'POST',
    capability: 'drafts.review',
    readOnly: false,
    description: 'Move an article that is In Review back to Drafts.',
    inputSchema: objectSchema({ id: ID, etag: ETAG }, ['id', 'etag']),
    toRequest: ({ id, etag }) => ({ params: { id }, body: { etag } }),
  },
  {
    name: 'list_published',
    title: 'List published posts',
    action: 'listPublished',
    method: 'GET',
    capability: 'published.read',
    readOnly: true,
    description: 'The posts that are live on the site, as visitors read them.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'get_published',
    title: 'Read a published post',
    action: 'getPublished',
    method: 'GET',
    capability: 'published.read',
    readOnly: true,
    description: 'One live post, by its slug or id.',
    inputSchema: objectSchema({ slugOrId: { type: 'string' } }, ['slugOrId']),
    toRequest: ({ slugOrId }) => ({ params: { slugOrId } }),
  },
  {
    name: 'get_writing_guide',
    title: 'How to write for the site',
    action: 'writingGuide',
    method: 'GET',
    capability: null,
    readOnly: true,
    description:
      "The owner's voice, the layouts to rotate through, the content blocks and their exact syntax, and the rules the site checks. Read it before drafting or rewriting any post.",
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'check_readiness',
    title: 'Check a post against the publish checks',
    action: 'checkReadiness',
    method: 'GET',
    capability: 'drafts.read',
    readOnly: true,
    description:
      'Runs the quality and image checks the site runs at publish time and returns both reports with every issue. Changes nothing.',
    inputSchema: objectSchema({ id: CONTENT_ID }, ['id']),
    toRequest: ({ id }) => ({ params: { id } }),
  },
  {
    name: 'list_calendar',
    title: 'Read the content calendar',
    action: 'readCalendar',
    method: 'GET',
    capability: 'calendar.schedule',
    readOnly: true,
    description:
      'Posts scheduled to publish, posts that went live in the last week, and posts that are approved or in review with no date yet. Times are UTC.',
    inputSchema: objectSchema({
      days: { type: 'string', description: 'How many days ahead to read, 1 to 180. Default 60.' },
    }),
    toRequest: ({ days }) => ({ query: days ? { days } : {} }),
  },
  {
    name: 'schedule_post',
    title: 'Put a post on the content calendar',
    action: 'schedulePost',
    method: 'POST',
    capability: 'calendar.schedule',
    readOnly: false,
    description:
      'Approves a post that is In Review, Approved or Forge ready and passes every publish check, and sets when the site publishes it. Only when the owner asks; confirm the date and time with them first.',
    inputSchema: objectSchema(
      {
        id: CONTENT_ID,
        scheduledPublishDate: {
          type: 'string',
          description: 'When to publish, as an ISO 8601 date and time with its offset, in the future.',
        },
      },
      ['id', 'scheduledPublishDate'],
    ),
    toRequest: ({ id, scheduledPublishDate }) => ({ params: { id }, body: { scheduledPublishDate } }),
  },
  {
    name: 'unschedule_post',
    title: 'Take a post off the content calendar',
    action: 'unschedulePost',
    method: 'POST',
    capability: 'calendar.schedule',
    readOnly: false,
    description: 'Clears a post\'s publish date. Its status stays, so it waits for a new date.',
    inputSchema: objectSchema({ id: CONTENT_ID }, ['id']),
    toRequest: ({ id }) => ({ params: { id }, body: {} }),
  },
  {
    name: 'publish_post',
    title: 'Publish a post now',
    action: 'publishPost',
    method: 'POST',
    capability: 'posts.publish',
    readOnly: false,
    description:
      'Publishes a post that is In Review, Approved or Forge ready, through every check the site runs for a person; none can be skipped. Only when the owner asks you to in the conversation. Answers with the public address.',
    inputSchema: objectSchema({ id: CONTENT_ID }, ['id']),
    toRequest: ({ id }) => ({ params: { id }, body: {} }),
  },
  {
    name: 'send_capture',
    title: 'Send a capture to the Second Brain',
    action: 'submitCandidate',
    method: 'POST',
    capability: 'brain.capture',
    readOnly: false,
    description:
      'Hands the Second Brain one idea, saved web address or short note to consider, and answers a receipt id. The site decides whether it becomes a note; this cannot read notes, write one, set a tag or publish. Never send anything the owner said is not for the brain, nor family or private work material. The same sourceId and text sent again changes nothing: to correct a url, kind or authorship, send it with a new sourceId.',
    inputSchema: objectSchema(
      {
        text: { type: 'string', description: 'What was captured, as the owner said or wrote it. At most 16 KB.' },
        sourceId: {
          type: 'string',
          description: 'A stable id for where it came from (a message id, a bookmark id), so a retry is not stored twice.',
        },
        kind: { type: 'string', enum: ['idea', 'saved-url', 'note'], description: 'Default idea. A saved-url needs url.' },
        url: { type: 'string', description: 'The web address, for a saved-url.' },
        capturedAt: { type: 'string', description: 'When it was captured, ISO 8601. Default now.' },
        authorship: {
          type: 'string',
          enum: ['owner-words', 'lightly-cleaned', 'ai-written'],
          description: 'Whose words the text is. Required: owner-words, lightly-cleaned (the owner\'s words, tidied) or ai-written for anything you wrote.',
        },
        notForBrain: {
          type: 'boolean',
          description: 'True when the owner said this is not for the brain, in any words: nothing is stored. Set this and do not rely on the text saying so.',
        },
      },
      ['text', 'sourceId', 'authorship'],
    ),
    toRequest: (args) => ({ body: args }),
  },
  {
    name: 'get_capture_status',
    title: 'Ask what became of a capture',
    action: 'candidateStatus',
    method: 'GET',
    capability: 'brain.capture',
    readOnly: true,
    description:
      'Where one capture this key sent stands: received, admitted, proposed or dropped, and why. Nothing of the brain itself.',
    inputSchema: objectSchema(
      { receiptId: { type: 'string', description: 'The receipt id send_capture answered.' } },
      ['receiptId'],
    ),
    toRequest: ({ receiptId }) => ({ params: { receiptId } }),
  },
]);

export const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** A tool is offered when its capability is on for the key (the status tool always). */
export function toolsFor(record) {
  const on = new Set(enabledCapabilities(record || {}));
  return TOOLS.filter((tool) => tool.capability === null || on.has(tool.capability));
}

/** What tools/list answers for one tool. */
export function describeTool(tool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: false,
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
  };
}

/**
 * The arguments, checked against the tool's schema: an object, every
 * required name present as a non-empty string (or object, for `fields`), and
 * no name the schema does not list. Deeper checks are the route's own.
 * Returns an error message, or null when the arguments may go on.
 */
export function argumentProblem(tool, args) {
  if (!isObject(args)) return 'arguments must be an object';
  const { properties = {}, required = [] } = tool.inputSchema;
  const unknown = Object.keys(args).filter((name) => !Object.hasOwn(properties, name));
  if (unknown.length) return `Not an argument of ${tool.name}: ${unknown.join(', ')}`;
  for (const name of required) {
    const value = args[name];
    const expectsObject = properties[name]?.type === 'object';
    const present = expectsObject ? isObject(value) : typeof value === 'string' && value.length > 0;
    if (!present) return `${name} is required${expectsObject ? ' (an object)' : ''}`;
  }
  return null;
}

/**
 * The request a route handler reads, built from a tool call: the caller's
 * own headers (the user agent the audit row records), the path parameters,
 * the query string a GET route reads, and the body as `json()`, with its true Content-Length so the routes' size
 * limits read it as they read any request. No stream, so the bounded reader
 * takes the `json()` path (bounded-body.js).
 */
export function toolRequest(original, method, { params = {}, query = {}, body } = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const length = String(Buffer.byteLength(text, 'utf8'));
  return {
    method,
    url: original?.url || '',
    params,
    query: new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])),
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        if (key === 'content-length') return body === undefined ? null : length;
        if (key === 'content-type') return body === undefined ? null : 'application/json';
        return original?.headers?.get?.(name) ?? null;
      },
    },
    json: async () => (body === undefined ? {} : JSON.parse(text)),
    text: async () => text,
  };
}

/** A route's HTTP answer as an MCP tool result. A refusal is a tool error the model can read and act on. */
export function toolResult(response) {
  const status = Number(response?.status) || 500;
  const raw = typeof response?.body === 'string' ? response.body : '';
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const ok = status >= 200 && status < 300;
  const text = raw || JSON.stringify({ ok, status });
  return {
    content: [{ type: 'text', text }],
    ...(isObject(parsed) ? { structuredContent: parsed } : {}),
    isError: !ok,
  };
}
