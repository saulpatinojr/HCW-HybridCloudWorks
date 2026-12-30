/**
 * brain/held.js — Bee notes stay with the owner until they are filed
 * (ADR 0058).
 *
 * A note that came from the owner's Bee is held while it is in the Inbox:
 * only the owner, signed in on the site, can see it. So is a recovery copy of
 * one. The Obsidian plugin and an agent key that works in the Second Brain on
 * the owner's behalf get the workspace through `forAgent` and `forPlugin`, in
 * which a held note does not exist. Filing the note out of the Inbox ends
 * that: the save makes a new event, so the plugin gets it on its next sync.
 */
import { BEE_NOTE, fail } from './model.js';

export const isBeeNote = (id) => BEE_NOTE.test(String(id || ''));
export const isHeld = (record) =>
  Boolean(record) &&
  record.inbox !== false &&
  (isBeeNote(record.id) ||
    (record.type === 'conflict' && isBeeNote(record.conflictOf)));

const visible = (records) => records.filter((record) => !isHeld(record));

/**
 * What the plugin is told about a note it may not have: an archived, empty
 * one. A vault that has the file moves it to its own trash, and one that never
 * had it does nothing. Version 0 matches no stored note, so a file taken back
 * out of the trash cannot be saved over the one here.
 */
export const absent = (id, seq = 0) => ({
  id,
  type: 'note',
  title: 'Not in Obsidian',
  body: '',
  tags: [],
  links: [],
  collections: [],
  urls: [],
  properties: {},
  archived: true,
  inbox: false,
  version: 0,
  seq,
});

/**
 * Read pages with `readPage(after)` until `limit` visible rows are found. A
 * page is filled up again after held rows are left out of it, because a short
 * page tells the caller there is no more.
 */
async function filled(readPage, keep, limit, after) {
  const found = [];
  for (let from = after; ; ) {
    const page = await readPage(from);
    found.push(...page.filter(keep));
    if (page.length < limit || found.length >= limit)
      return found.slice(0, limit);
    from = page.at(-1).seq;
  }
}

/** The reads both share: a held note, and what it held before it was filed, are not there. */
const hiding = (repo) => ({
  ...repo,
  async read(id) {
    const record = await repo.read(id);
    return isHeld(record) ? null : record;
  },
  list(options = {}) {
    const limit = options.limit ?? 50;
    const readPage = (after) => repo.list({ ...options, limit, after });
    return filled(readPage, (one) => !isHeld(one), limit, options.after);
  },
  history: (id, before) =>
    filled(
      (from) => repo.history(id, from),
      (revision) => !isHeld(revision.result),
      50,
      before,
    ),
  backlinks: async (id) => visible(await repo.backlinks(id)),
  erase: undefined,
});

/** The workspace for an agent key: a save over a held note is refused without saying what is there. */
export const forAgent = (repo) => ({
  ...hiding(repo),
  async commit(record, options) {
    const current = await repo.read(record.id);
    if (isHeld(current) || (isBeeNote(record.id) && !current))
      fail(404, 'NOT_FOUND', 'Item no longer available.');
    return repo.commit(record, options);
  },
});

/**
 * The workspace for the Obsidian plugin: a note that was held again or deleted
 * after the plugin got it is answered as `absent`, both when the plugin asks
 * what changed and when it saves an edit of its own.
 */
export const forPlugin = (repo) => ({
  ...hiding(repo),
  async changes(after, limit) {
    const page = await repo.changes(after, limit);
    return {
      ...page,
      items: page.items.map((item) =>
        isHeld(item) ? absent(item.id, item.seq) : item,
      ),
    };
  },
  async commit(record, options) {
    if (isBeeNote(record.id)) {
      const current = await repo.read(record.id);
      if (!current || isHeld(current))
        fail(412, 'CONFLICT', 'This note is no longer in Obsidian’s part of the workspace.', {
          current: absent(record.id),
        });
    }
    return repo.commit(record, options);
  },
});
