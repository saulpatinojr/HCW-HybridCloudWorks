import { randomUUID } from "node:crypto";
import { hash, needsPush, notePath, statusCounts } from "./notes.js";
import { syncReferences } from "./references.js";
export { notePath };
// A site answer that will not change on a retry: the note itself was
// refused. Sign-in (401, 403), a newer copy (412), timeouts (408) and
// throttling (429) are not; nor is a failure with no answer at all.
const RETRYABLE = new Set([401, 403, 408, 412, 429]);
export const refusedForGood = (error) =>
  error?.status >= 400 && error.status < 500 && !RETRYABLE.has(error.status);
const refusalText = (error) =>
  error.status === 413
    ? "The site refused the note: it is too large."
    : `The site refused the note (HTTP ${error.status}).`;
export class SyncEngine {
  constructor({ files, api, state, persist, report }) {
    Object.assign(this, { files, api, state, persist, report });
    this.state.entries ||= {};
    this.state.references ||= {};
    this.state.cursor ||= 0;
  }
  // Enroll notes by path. Each note gets a new id at version 0 and reaches
  // the site on its first push, the same way whether one note or a whole
  // folder was picked. A path already enrolled is skipped and left exactly
  // as it is. Answers what happened to each path, so one note that cannot be
  // read never stops the rest.
  async enroll(paths) {
    const result = { enrolled: [], skipped: [], failed: [] };
    const known = new Set(Object.values(this.state.entries).map((e) => e.path));
    for (const path of new Set(paths)) {
      if (known.has(path)) {
        result.skipped.push({ path, reason: "Already enrolled." });
        continue;
      }
      let item;
      try {
        const raw = await this.files.read(path);
        if (raw === null) throw new Error("missing");
        item = this.files.decode(raw, path);
      } catch {
        // No note text or error text in the answer: the owner sees the path.
        result.failed.push({ path, reason: "The note could not be read." });
        continue;
      }
      // A copied note never silently adopts another enrolled note's identity.
      const id = randomUUID();
      this.state.entries[id] = {
        path,
        version: 0,
        seq: 0,
        hash: null,
        item: { ...item, id },
      };
      known.add(path);
      result.enrolled.push({ path, id });
    }
    await this.persist();
    return result;
  }
  // Send notes just enrolled, one at a time through the same push as every
  // sync, so each gets its own answer. Only the ids given are touched, and
  // only while they are still at version 0: a note already on the site is
  // never sent again from here. A note the site refuses for good is taken
  // back out of the enrolled set (nothing of it is on the site) and listed;
  // a sign-in or network problem stops the run and leaves the rest enrolled
  // for the next sync.
  async sendEnrolled(ids) {
    const result = { sent: [], failed: [], waiting: [] };
    const todo = ids
      .map((id) => [id, this.state.entries[id]])
      .filter(([, entry]) => entry && entry.version === 0);
    if (this.running) {
      result.waiting = todo.map(([, entry]) => entry.path);
      return result;
    }
    this.running = true;
    try {
      for (let i = 0; i < todo.length; i++) {
        const [id, entry] = todo[i];
        try {
          await this.push(id, entry);
          (entry.version > 0 ? result.sent : result.waiting).push(entry.path);
        } catch (error) {
          if (!refusedForGood(error)) {
            result.waiting.push(...todo.slice(i).map(([, e]) => e.path));
            break;
          }
          delete this.state.entries[id];
          await this.persist();
          result.failed.push({ path: entry.path, reason: refusalText(error) });
        }
      }
    } finally {
      this.running = false;
    }
    return result;
  }
  async preserve(item, raw, conflictOf) {
    const id = randomUUID();
    const copy = {
      ...this.files.decode(raw, ""),
      id,
      type: "conflict",
      title: `Recovery: ${item.title}`.slice(0, 300),
      conflictOf,
      archived: false,
    };
    copy.links = [...new Set([...(copy.links || []), conflictOf])];
    const path = notePath(copy, "Conflicts");
    const encoded = this.files.encode(copy, raw);
    await this.files.create(path, encoded);
    this.state.entries[id] = {
      path,
      version: 0,
      seq: 0,
      hash: null,
      item: copy,
    };
    await this.persist();
    return copy;
  }
  async push(id, entry) {
    const raw = await this.files.read(entry.path);
    if (!needsPush(entry, raw)) return;
    if (!entry.pending) await this.stage(id, entry, raw);
    const pending = entry.pending;
    try {
      const saved = await this.api.push(pending);
      await this.accept(entry, pending, saved);
    } catch (error) {
      await this.rejected(id, entry, raw, error);
    }
  }
  // Record what is about to be sent before sending it, so a send cut short
  // is retried with the same mutation id.
  async stage(id, entry, raw) {
    const decoded =
      raw === null ? entry.item : this.files.decode(raw, entry.path);
    const item = {
      ...decoded,
      id,
      type: entry.item.type,
      ...(entry.item.conflictOf && { conflictOf: entry.item.conflictOf }),
      archived: raw === null || decoded.archived === true,
    };
    entry.pending = {
      item,
      version: entry.version,
      mutationId: randomUUID(),
      raw,
    };
    await this.persist();
  }
  // The site stored the note: take its version, and write its copy back
  // when nothing was edited locally in the meantime.
  async accept(entry, pending, saved) {
    Object.assign(entry, {
      version: saved.item.version,
      seq: saved.item.seq,
      hash: pending.raw === null ? null : hash(pending.raw),
      item: saved.item,
    });
    delete entry.pending;
    if (
      pending.raw !== null &&
      (await this.files.read(entry.path)) === pending.raw
    ) {
      const encoded = this.files.encode(saved.item, pending.raw);
      await this.files.compareAndWrite(entry.path, pending.raw, encoded);
      entry.hash = hash(encoded);
    }
    await this.persist();
  }
  // A 412 means the site holds a newer version. Anything else is rethrown.
  async rejected(id, entry, raw, error) {
    if (error.status !== 412) throw error;
    // Preserve the local text BEFORE accepting any remote replacement.
    if (raw !== null) await this.preserve(entry.item, raw, id);
    const remote = error.details?.current;
    if (!remote) throw error;
    delete entry.pending;
    Object.assign(entry, {
      version: remote.version,
      seq: 0,
      hash: raw === null ? null : hash(raw),
      item: remote,
    });
    await this.persist();
    this.report("Conflict preserved in HCW/Conflicts. Review both versions.");
  }
  async apply(item) {
    let entry = this.state.entries[item.id];
    if (entry && item.seq <= entry.seq) return;
    if (!entry) {
      if (item.archived) return;
      entry = { path: notePath(item), version: 0, hash: null, item };
      this.state.entries[item.id] = entry;
    }
    const raw = await this.files.read(entry.path);
    if (raw !== null && entry.hash !== null && hash(raw) !== entry.hash)
      await this.preserve(entry.item, raw, item.id);
    // compareAndWrite uses Vault.process and refuses if another local edit
    // happened while the network or conflict preservation was in progress.
    if (item.archived) {
      if (raw !== null) await this.files.trashIfUnchanged(entry.path, raw);
      Object.assign(entry, {
        item,
        version: item.version,
        seq: item.seq,
        hash: null,
      });
    } else {
      const encoded = this.files.encode(item, raw || "");
      await this.files.compareAndWrite(entry.path, raw, encoded);
      Object.assign(entry, {
        item,
        version: item.version,
        seq: item.seq,
        hash: hash(encoded),
      });
    }
    await this.persist();
  }
  // Answers the references that could not be written, one sentence each.
  async references() {
    return syncReferences(this);
  }
  async run({ references = false } = {}) {
    if (this.running) return;
    this.running = true;
    try {
      // Bound a cycle; newly created recovery copies push next cycle.
      for (const [id, entry] of Object.entries(this.state.entries))
        await this.push(id, entry);
      await this.pullAll();
      const skipped = references ? await this.references() : [];
      this.state.lastSuccessfulSync = new Date().toISOString();
      this.state.lastError = null;
      await this.persist();
      await this.sendStatus(this.state.lastSuccessfulSync, "none");
      // A reference that could not be written does not fail the sync, but
      // the status line says so instead of a plain "Synced".
      const note = skipped.length
        ? `; ${skipped.length} reference(s) skipped: ${skipped[0]}`
        : "";
      this.report(`Synced ${new Date().toLocaleTimeString()}${note}`);
    } catch (error) {
      this.state.lastError =
        error.status === 401
          ? "Sign in again to resume sync."
          : "Sync paused. Local changes are retained; use Sync now to retry.";
      await this.persist();
      await this.sendStatus(
        this.state.lastSuccessfulSync || null,
        error.status === 401 ? "authentication" : "unavailable",
      );
      this.report(this.state.lastError);
      throw error;
    } finally {
      this.running = false;
    }
  }
  // Apply every page of changes from the site, saving the cursor after each.
  async pullAll() {
    let more;
    do {
      const page = await this.api.pull(this.state.cursor);
      if (page.protocol !== 1)
        throw new Error("Update the plugin before continuing synchronization.");
      for (const item of page.items) await this.apply(item);
      this.state.cursor = page.cursor;
      await this.persist();
      more = page.hasMore;
    } while (more);
  }
  // Tell the site how this vault is doing, when the API offers it. A failed
  // status call never fails the sync.
  async sendStatus(lastSuccessfulSync, error) {
    await this.api
      .status?.({
        ...statusCounts(this.state.entries),
        lastSuccessfulSync,
        error,
      })
      .catch(() => {});
  }
}
