/**
 * index-doc.js — the one admin_config document that says which style packs are
 * installed, and the pure changes to it. library.js reads and writes it.
 *
 * It holds no part of a pack but its name and the words the Image Prompts page
 * shows; the pack itself stays in its zip.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { contains } from '../cover-style/brief.js';
import { StylePackRefused } from './refusal.js';

export const STYLE_PACKS_CONFIG_ID = 'style_packs';
/** The mark on an image set that comes from a style pack. */
export const STYLE_PACK_LAYOUT = 'style-pack';
const KEPT_VERSIONS = 5;
const MAX_PACKS = 30;

const refuse = (message, options) => {
  throw new StylePackRefused(message, options);
};
const MISSING = Object.freeze({ status: 404, code: 'STYLE_PACK_NOT_FOUND' });
const CONFLICT = Object.freeze({ status: 409, code: 'STYLE_PACK_CONFLICT' });

/** The stored document, or an empty one: no packs, no default. */
export const asIndex = (stored) => ({
  id: STYLE_PACKS_CONFIG_ID,
  configScope: ADMIN_CONFIG_PARTITION,
  defaultPack: '',
  packs: {},
  ...stored,
});

const versionNumbers = (version) => version.split('.').map(Number);
/** Newest first. */
const byVersion = (a, b) => {
  const [left, right] = [versionNumbers(a.version), versionNumbers(b.version)];
  const at = left.findIndex((value, index) => value !== right[index]);
  return at === -1 ? 0 : right[at] - left[at];
};

/** An installed pack by its id, or a refusal. */
export function packIn(index, id) {
  if (!Object.hasOwn(index.packs, id)) refuse('No style pack of that name is installed.', MISSING);
  return index.packs[id];
}

/** What is stored of one version of an installed pack. */
export function versionIn(pack, version = pack.active) {
  return pack.versions.find((one) => one.version === version) ?? refuse('That version of the style pack is not here any more.', MISSING);
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Why a checked pack cannot be added beside what is here; nothing when it can. */
function checkRoom(index, { id, name }, sha256, version) {
  const others = Object.values(index.packs).filter((pack) => pack.id !== id);
  if (others.some((pack) => sameName(pack.name, name))) refuse('Another style pack already has that name.', CONFLICT);
  if (others.length >= MAX_PACKS) refuse(`This site keeps at most ${MAX_PACKS} style packs. Remove one first.`, CONFLICT);
  const installed = index.packs[id];
  if (installed && installed.name !== name) refuse(`This pack is installed under the name ${installed.name}. A new version has to keep it.`, CONFLICT);
  const twin = installed?.versions.find((one) => one.version === version);
  if (twin && twin.sha256 !== sha256) refuse('That version is already installed with other contents. Give the changed pack a new version number.', CONFLICT);
}

/**
 * The index with one more version. The first version of a pack is in use at
 * once; a later one waits beside the version in use.
 *
 * @returns {{ index: object, dropped: object[] }} `dropped` are old versions that no longer fit
 */
export function withVersion(index, pack, stored) {
  checkRoom(index, pack, stored.sha256, stored.version);
  const installed = index.packs[pack.id] ?? { id: pack.id, name: pack.name, active: stored.version, on: true, versions: [] };
  const all = [stored, ...installed.versions.filter(({ version }) => version !== stored.version)].sort(byVersion);
  const kept = all.filter((one) => one.version === installed.active || one.version === stored.version);
  const rest = all.filter((one) => !kept.includes(one));
  const room = KEPT_VERSIONS - kept.length;
  const versions = [...kept, ...rest.slice(0, room)].sort(byVersion);
  return { index: { ...index, packs: { ...index.packs, [pack.id]: { ...installed, versions } } }, dropped: rest.slice(room) };
}

const withPack = (index, pack) => ({ ...index, packs: { ...index.packs, [pack.id]: pack } });

/** The changes the owner can make to an installed pack. */
export const CHANGES = Object.freeze({
  /** Use another of its versions, newer or older. */
  use: (index, { id, version }) => {
    const pack = packIn(index, id);
    versionIn(pack, version);
    return withPack(index, { ...pack, active: version });
  },
  /** Make new pictures in it when no other image set applies. */
  makeDefault: (index, { id }) => {
    const pack = packIn(index, id);
    return { ...withPack(index, { ...pack, on: true }), defaultPack: id };
  },
  /** Go back to the site's own cover when no other image set applies. */
  clearDefault: (index) => ({ ...index, defaultPack: '' }),
  turnOn: (index, { id }) => withPack(index, { ...packIn(index, id), on: true }),
  turnOff: (index, { id }) => {
    if (index.defaultPack === id) refuse('This is the default style. Make another one the default first.', CONFLICT);
    return withPack(index, { ...packIn(index, id), on: false });
  },
});

/** The index without a pack. */
export function withoutPack(index, id) {
  packIn(index, id);
  if (index.defaultPack === id) refuse('This is the default style. Make another one the default first.', CONFLICT);
  const { [id]: _removed, ...packs } = index.packs;
  return { ...index, packs };
}

/** An installed pack as an image set, the shape the Image Prompts page and the generators read. */
export function setOf(pack) {
  const { version, set } = versionIn(pack);
  return { id: pack.name, name: pack.name, layout: STYLE_PACK_LAYOUT, stylePack: pack.id, packVersion: version, builtIn: true, version: 1, history: [], aspectRatio: '', tags: ['style pack'], ...set };
}

/** The one prompt of a pack's set, for the lists that need one to pick. The pack's own instructions are never shown. */
export const setPromptOf = ({ name }) => ({ id: `${name}-pack`, name: 'Style pack', setName: name, additionalParameters: '', slotTemplates: {}, builtIn: true });

export const isStylePackSet = (set) => set?.layout === STYLE_PACK_LAYOUT;

/** The packs that are on. */
const packsOn = (index) => Object.values(index.packs).filter(({ on }) => on);

/** The sets of every pack that is on. */
export const setsOf = (index) => packsOn(index).map(setOf);

/** The topics of the version in use; a pack added before packs had topics has none. */
export const topicsOf = (pack) => versionIn(pack).topics ?? [];

/**
 * The pack made for what `title` is about: one of its topics stands in the
 * title as whole words, in any letter case. When several do, the longest topic
 * wins, because it says the most; then the pack whose name comes first.
 *
 * @returns {object|null} an installed pack
 */
export function packForTitle(index, title) {
  const found = packsOn(index).flatMap((pack) => topicsOf(pack).filter((topic) => contains(title, topic)).map((topic) => ({ pack, topic })));
  found.sort((a, b) => b.topic.length - a.topic.length || a.pack.name.localeCompare(b.pack.name));
  return found[0]?.pack ?? null;
}
