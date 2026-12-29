/**
 * handlers.js — the style packs of Image Prompts:
 *
 *   GET    cms/style-packs                 what is installed, and what uses each
 *   POST   cms/style-packs                 add one from its zip { dataBase64 }
 *   POST   cms/style-packs/{id}            { action, version? }: one of index-doc.js CHANGES
 *   DELETE cms/style-packs/{id}            take one out
 *   GET    cms/style-packs/{id}/preview    its sample pictures; ?version= for one not in use
 *
 * Looking needs an editor, changing a publisher, because a pack decides how
 * every new picture on the public site looks. No route hands out a pack's
 * files, and an audit row holds the pack's id and version, never its contents.
 */
import { recordMutationAudit } from '../audit.js';
import { clearAssignmentsForSet } from '../cms/image-prompts/store.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { renderPictures as defaultRenderPictures } from './draw/render.js';
import { CHANGES, topicsOf } from './index-doc.js';
import { createStylePackLibrary } from './library.js';
import { StylePackRefused } from './refusal.js';
import { MAX_ZIP_BYTES } from './unzip.js';

const EDITOR = 'editor';
const PUBLISHER = 'publisher';
const MAX_BASE64_CHARS = Math.ceil(MAX_ZIP_BYTES / 3) * 4;
/** Covers shown after the first sample's whole set. */
const MORE_COVERS = 3;
const ID = /^[a-z][a-z0-9-]{0,39}$/;

// Private, never stored by a browser cache: the pictures show a style that is not public.
const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

/** What the page is shown of a version: never where its zip is kept. */
const versionView = ({ version, bytes, addedAt, objects, mascot, samples }) => ({ version, bytes, addedAt, objects, mascot, samples });

/** The pages whose pictures are made with the set `name`. */
const pagesOf = (assignments, name) => assignments.filter(({ setName }) => setName === name).map(({ pagePath, id }) => pagePath || id);

/** The list the page shows. */
function listView({ defaultPack, packs }, assignments) {
  const shown = Object.values(packs).map((pack) => {
    const { id, name, active, on, versions } = pack;
    const { use, layouts } = versions.find(({ version }) => version === active);
    return { id, name, active, on, isDefault: id === defaultPack, use, topics: topicsOf(pack), layouts, versions: versions.map(versionView), pages: pagesOf(assignments, name) };
  });
  return { success: true, defaultPack, packs: shown.sort((a, b) => a.name.localeCompare(b.name)), maxBytes: MAX_ZIP_BYTES };
}

async function listing({ store }, index) {
  const assignments = await store.queryDocs('image_prompt_pages', 'SELECT c.id, c.pagePath, c.setName FROM c', []);
  return listView(index, assignments);
}

const audit = (deps, action, { user, context, id, details = {} }) =>
  recordMutationAudit(deps.store, { action, actor: { oid: user.oid, sub: user.sub }, resource: `style-packs:${id}`, details, now: deps.now, uuid: deps.uuid, context });

async function readZip(request) {
  const tooLarge = () => new StylePackRefused(`The zip is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB. Nothing was changed.`, { status: 413 });
  const read = await readJsonBodyWithin(request, MAX_BASE64_CHARS + 4096);
  if (read.tooLarge) throw tooLarge();
  const data = typeof read.body.dataBase64 === 'string' ? read.body.dataBase64 : '';
  if (data.length > MAX_BASE64_CHARS) throw tooLarge();
  if (!data) throw new StylePackRefused('Choose the zip of a style pack.', { status: 400 });
  return Buffer.from(data, 'base64');
}

/** The pack id a route names. */
function idOf(request) {
  const id = String(request.params?.id || '');
  if (!ID.test(id)) throw new StylePackRefused('A style pack id is required.', { status: 400 });
  return id;
}

const ROUTES = Object.freeze({
  list: {
    role: EDITOR,
    failure: 'The style packs could not be read.',
    run: async (deps) => json(200, await listing(deps, await deps.library.read())),
  },
  upload: {
    role: PUBLISHER,
    failure: 'The style pack could not be added.',
    run: async (deps, { request, user, context }) => {
      const { index, id, version } = await deps.library.install(await readZip(request));
      await audit(deps, 'style_pack_added', { user, context, id, details: { version } });
      return json(200, { ...(await listing(deps, index)), added: { id, version } });
    },
  },
  change: {
    role: PUBLISHER,
    failure: 'The style pack could not be changed.',
    run: async (deps, { request, user, context }) => {
      const id = idOf(request);
      const { body } = await readJsonBodyWithin(request, 4096);
      const action = String(body?.action || '');
      if (!Object.hasOwn(CHANGES, action)) throw new StylePackRefused('That is not something a style pack can be asked to do.', { status: 400 });
      const version = String(body.version || '');
      // A version that cannot be read is never put in use.
      if (action === 'use') await deps.library.load(id, version);
      const { index } = await deps.library.change(action, { id, version });
      await audit(deps, 'style_pack_changed', { user, context, id, details: { action, ...(version ? { version } : {}) } });
      return json(200, await listing(deps, index));
    },
  },
  remove: {
    role: PUBLISHER,
    failure: 'The style pack could not be removed.',
    run: async (deps, { request, user, context }) => {
      const id = idOf(request);
      const name = (await deps.library.read()).packs[id]?.name;
      const { index } = await deps.library.remove(id);
      await clearAssignmentsForSet(deps.store, name, deps.now().toISOString());
      await audit(deps, 'style_pack_removed', { user, context, id });
      return json(200, await listing(deps, index));
    },
  },
  preview: {
    role: EDITOR,
    failure: 'The sample pictures could not be drawn.',
    run: async (deps, { request }) => {
      const id = idOf(request);
      const pack = await deps.library.load(id, request.query?.get('version') || undefined);
      const [first, ...others] = pack.samples;
      const pictures = first ? await deps.renderPictures({ pack, form: first }) : [];
      for (const form of others.slice(0, MORE_COVERS)) pictures.push(...(await deps.renderPictures({ pack, form, only: 'cover' })));
      return json(200, { success: true, id, version: pack.version, pictures: pictures.map(({ slot, buffer, width, height }) => ({ slot, width, height, dataBase64: buffer.toString('base64') })) });
    },
  },
});

/** The answer for a pack that is refused: the sentence that says why. */
const refusal = (error) => json(error.status || 422, { success: false, code: error.code, error: authoredMessage(error, 'The style pack was refused.') });

/**
 * @param {{ guard: { requireRole: Function }, store: object, blobs: object, renderPictures?: Function, now?: () => Date, uuid?: () => string }} deps
 */
export function createStylePackHandlers({ guard, store, blobs, renderPictures = defaultRenderPictures, now = () => new Date(), uuid = () => crypto.randomUUID() }) {
  const deps = { store, renderPictures, now, uuid, library: createStylePackLibrary({ store, blobs, now }) };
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
