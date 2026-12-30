/**
 * handlers.js — the owner's writing guidelines, for the Voice & profile tab:
 *
 *   GET   cms/writing-guidelines                 the three files in use, their versions, and what reads them
 *   GET   cms/writing-guidelines/{id}?version=   the text of a version that is not in use
 *   POST  cms/writing-guidelines/{id}            { action, text?, version?, basedOn? }: one of files.js CHANGES
 *
 * Reading needs an editor, changing a publisher, because a file decides how
 * everything the site writes sounds. Nothing here is public: every route wants
 * a signed-in admin, no answer may be stored by a browser or a proxy, and an
 * audit row holds the file's name and version, never its text.
 */
import { AI_TASKS, isMediaTask } from '../ai/tasks.js';
import { recordMutationAudit } from '../audit.js';
import { actorName } from '../auth/actor-name.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { CHANGES, GUIDELINE_FILES, GUIDELINE_IDS, GuidelineRefused, MAX_GUIDELINE_CHARS, activeVersion, versionOf } from './files.js';
import { changeRecord, readRecord } from './library.js';

/** Four bytes is the longest a character gets, and JSON may escape every one of them. */
const MAX_BODY_BYTES = MAX_GUIDELINE_CHARS * 6 + 4096;

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

const versionView = ({ version, label, fingerprint, savedAt, savedBy, text }) => ({ version, label, fingerprint, savedAt, savedBy, chars: text.length });

function fileView(id, { record, etag }) {
  const { name, purpose } = GUIDELINE_FILES[id];
  return { id, name, purpose, etag, active: record.active, text: activeVersion(record)?.text ?? '', versions: record.versions.map(versionView) };
}

/**
 * Who reads the files, from the AI task registry itself, so the page cannot
 * say one thing while the router does another. The agents' writing guide is
 * the one reader that is not an AI task.
 */
export function readers() {
  const tasks = Object.entries(AI_TASKS)
    .filter(([, task]) => !isMediaTask(task))
    .map(([id, { label, writing }]) => ({ id, label, reads: writing.reads, why: writing.reads ? writing.except : writing.why }));
  return [...tasks, { id: 'agentGuide', label: 'Your agents (Claude, Koda) through the site\u2019s writing guide', reads: true, why: '' }];
}

async function page({ store }) {
  const files = await Promise.all(GUIDELINE_IDS.map(async (id) => fileView(id, await readRecord(store, id))));
  return json(200, { success: true, files, readers: readers(), maxChars: MAX_GUIDELINE_CHARS });
}

/** The file a route names. */
function idOf(request) {
  const id = String(request.params?.id || '');
  if (!Object.hasOwn(GUIDELINE_FILES, id)) throw new GuidelineRefused('There is no writing guideline of that name.', { status: 404, code: 'GUIDELINE_NOT_FOUND' });
  return id;
}

const ROUTES = Object.freeze({
  list: {
    role: 'editor',
    failure: 'Your writing guidelines could not be read.',
    run: (deps) => page(deps),
  },
  read: {
    role: 'editor',
    failure: 'That version could not be read.',
    run: async ({ store }, { request }) => {
      const id = idOf(request);
      const { record } = await readRecord(store, id);
      const { version, text } = versionOf(record, Number(request.query?.get('version')));
      return json(200, { success: true, id, name: GUIDELINE_FILES[id].name, version, text });
    },
  },
  change: {
    role: 'publisher',
    // Said when the write or the read after it failed, so it promises neither.
    failure: 'The server could not finish. Copy your text, then reload the page to see whether it was saved.',
    run: async (deps, { request, user, context }) => {
      const id = idOf(request);
      const read = await readJsonBodyWithin(request, MAX_BODY_BYTES);
      if (read.tooLarge) throw new GuidelineRefused(`${GUIDELINE_FILES[id].name} is too large. The most is ${MAX_GUIDELINE_CHARS} characters. Nothing was changed.`, { status: 413 });
      const { action, text, version, basedOn } = read.body;
      if (typeof action !== 'string' || !Object.hasOwn(CHANGES, action)) throw new GuidelineRefused('That is not something a writing guideline can be asked to do.', { status: 400 });
      const record = await changeRecord(deps, { id, action, basedOn, input: { text, version, savedBy: actorName(user, 'publisher') } });
      await recordMutationAudit(deps.store, {
        action: 'writing_guideline_changed',
        actor: { oid: user.oid, sub: user.sub },
        resource: `writing-guidelines:${id}`,
        details: { action, version: record.active },
        now: deps.now,
        uuid: deps.uuid,
        context,
      });
      return page(deps);
    },
  },
});

const refusal = (error) => json(error.status || 422, { success: false, code: error.code, error: authoredMessage(error, 'The writing guideline was refused.') });

/**
 * @param {{ guard: { requireRole: Function }, store: object, now?: () => Date, uuid?: () => string }} deps
 */
export function createWritingGuidelineHandlers({ guard, store, now = () => new Date(), uuid = () => crypto.randomUUID() }) {
  const deps = { store, now, uuid };
  const bind = ({ role, failure, run }) => async (request, context) => {
    const auth = await guard.requireRole(request, role);
    if (auth.error) return auth.error;
    try {
      return await run(deps, { request, context, user: auth.user });
    } catch (error) {
      return isAuthoredError(error) ? refusal(error) : errorResponse(context, failure, error, 500, request);
    }
  };
  return Object.fromEntries(Object.entries(ROUTES).map(([name, route]) => [name, bind(route)]));
}
