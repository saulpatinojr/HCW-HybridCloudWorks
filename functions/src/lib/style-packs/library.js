/**
 * library.js — the style packs this site has: installing one, loading one to
 * draw with, and changing which is used.
 *
 * A pack's zip is kept as it came, in the private `content` container under a
 * folder of its own (blob-paths.js reserves it, so no shared route can read,
 * write or list it). The site's own code holds no pack: with none installed,
 * covers are made the way they were before.
 *
 * Nothing is kept of a zip before all of it is checked (unzip.js, check.js),
 * and what is in use changes only when the owner says so.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import { HCW_COVER_SET } from '../cover-style/style.js';
import { provePack, readPack } from './check.js';
import { CHANGES, STYLE_PACKS_CONFIG_ID, asIndex, packForTitle, packIn, setOf, setsOf, versionIn, withVersion, withoutPack } from './index-doc.js';
import { StylePackRefused } from './refusal.js';
import { unzipPack } from './unzip.js';

export const STYLE_PACK_CONTAINER = 'content';
export const STYLE_PACK_FOLDER = 'style-packs/';
const KEPT_IN_MEMORY = 4;

/** Packs already read, by the path of their zip: the path carries the zip's fingerprint, so an entry is never stale. */
const loaded = new Map();
function keepInMemory(path, pack) {
  loaded.delete(path);
  loaded.set(path, pack);
  if (loaded.size > KEPT_IN_MEMORY) loaded.delete(loaded.keys().next().value);
  return pack;
}

/** The installed packs, as stored; an empty index when there are none. */
export async function readIndex(store) {
  return asIndex(await store.readDoc('admin_config', STYLE_PACKS_CONFIG_ID, ADMIN_CONFIG_PARTITION));
}

/** The set of an installed pack by the set's name, or null. */
export async function readPackSet(store, name) {
  return setsOf(await readIndex(store)).find((set) => set.name === name) ?? null;
}

/** The set of the pack made for what an article's title is about, or null. */
export async function readTopicPackSet(store, title) {
  const pack = packForTitle(await readIndex(store), title);
  return pack && setOf(pack);
}

/** The set new pictures are made in when no other applies, or null for the site's own cover. */
export async function readDefaultPackSet(store) {
  const { defaultPack, packs } = await readIndex(store);
  return defaultPack && Object.hasOwn(packs, defaultPack) ? setOf(packs[defaultPack]) : null;
}

/** Read, change, write; refused when somebody else changed it in between. */
async function changeIndex({ store, now }, change) {
  const { _etag, ...index } = await readIndex(store);
  const { index: next, ...rest } = change(index);
  const doc = { ...next, updatedAt: now().toISOString() };
  try {
    if (_etag) await store.replaceDocIfMatch('admin_config', { ...doc, _etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
    else await store.createDoc('admin_config', doc);
  } catch (error) {
    if (!isLostWriteRace(error)) throw error;
    throw new StylePackRefused('The style packs were changed in another tab. Reload the page and try again.', { status: 409, code: 'STYLE_PACK_CONFLICT' });
  }
  return { index: doc, ...rest };
}

/** A set the owner made keeps its name: a pack may not take it over. */
async function checkSetName(store, { id, name }) {
  if (name.toLowerCase() === HCW_COVER_SET.toLowerCase()) throw new StylePackRefused(`${HCW_COVER_SET} is the name of the site's own cover.`, { status: 409, code: 'STYLE_PACK_CONFLICT' });
  const installed = Object.hasOwn((await readIndex(store)).packs, id);
  if (!installed && (await store.readDoc('image_prompt_sets', name, name))) {
    throw new StylePackRefused('Image Prompts already has a set of that name. Rename that set first.', { status: 409, code: 'STYLE_PACK_CONFLICT' });
  }
}

const describe = (pack) => ({ use: pack.use, topics: pack.topics, set: pack.set, layouts: pack.layouts, objects: Object.keys(pack.library).length, mascot: pack.mascot?.name ?? '', samples: pack.samples.length });

/**
 * @param {{ store: object, blobs: { uploadBlob: Function, readBlobForDelivery: Function, deleteBlob?: Function }, now?: () => Date }} deps
 */
export function createStylePackLibrary({ store, blobs, now = () => new Date() }) {
  const dropZips = (versions) => Promise.all(versions.map(({ path }) => blobs.deleteBlob(STYLE_PACK_CONTAINER, path).catch(() => {})));

  /** Keep the zip; the same bytes are already there when an earlier try stopped after this step. */
  const keepZip = (path, zip) =>
    blobs.uploadBlob(STYLE_PACK_CONTAINER, path, zip, 'application/zip', { overwrite: false }).catch((error) => {
      if (!isAlreadyExists(error)) throw error;
    });

  /** Check a zip, all of it, and add it. */
  async function install(zip) {
    const files = unzipPack(zip);
    const pack = readPack(files);
    provePack(pack);
    await checkSetName(store, pack);
    const { sha256 } = files;
    const stored = { version: pack.version, sha256, bytes: zip.length, path: `${STYLE_PACK_FOLDER}${pack.id}/${pack.version}-${sha256.slice(0, 16)}.zip`, addedAt: now().toISOString(), ...describe(pack) };
    // Tried before the zip is kept, so a refusal leaves nothing behind.
    withVersion(await readIndex(store), pack, stored);
    await keepZip(stored.path, zip);
    const { index, dropped } = await changeIndex({ store, now }, (current) => withVersion(current, pack, stored));
    await dropZips(dropped);
    return { index, id: pack.id, version: pack.version };
  }

  /** An installed pack, ready to draw with. */
  async function load(id, version) {
    const pack = packIn(await readIndex(store), id);
    const { path } = versionIn(pack, version);
    if (loaded.has(path)) return keepInMemory(path, loaded.get(path));
    const blob = await blobs.readBlobForDelivery(STYLE_PACK_CONTAINER, path);
    if (!blob) throw new StylePackRefused('The zip of this style pack is missing from storage. Upload it again.', { status: 404, code: 'STYLE_PACK_ZIP_MISSING' });
    return keepInMemory(path, readPack(unzipPack(blob.body)));
  }

  /** One of CHANGES, by name. */
  const change = (name, input) => changeIndex({ store, now }, (index) => ({ index: CHANGES[name](index, input) }));

  /** Take a pack out, with every version's zip. Pictures made with it stay. */
  async function remove(id) {
    const { index, versions } = await changeIndex({ store, now }, (current) => ({ index: withoutPack(current, id), versions: packIn(current, id).versions }));
    await dropZips(versions);
    return { index };
  }

  return { install, load, change, remove, read: () => readIndex(store) };
}
