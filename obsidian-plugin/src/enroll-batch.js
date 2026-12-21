// Enrolling notes, one note or a whole folder's worth (#2267). The engine's
// enroll and sendEnrolled call these, so a note picked by a folder toggle
// gets exactly what a note picked on its own gets: a new id at version 0,
// then the same push as every sync.
import { randomUUID } from "node:crypto";

// The answers that refuse the note itself, so a retry would get the same
// answer: invalid content (400) and a note over the size limit (413). Every
// other failure, including a 404 (the site answers that when the Second
// Brain is not available to the account at all), sign-in (401, 403), a
// newer copy (412), throttling and the network, is about the connection and
// stops the run instead.
const REFUSALS = new Set([400, 413]);
export const refusedForGood = (error) => REFUSALS.has(error?.status);

// The site's own sentence for a refusal is a fixed one ("Notes may contain at
// most 128 KB of Markdown."), never note text, so it is shown when present.
export function refusalText(error) {
  const said = error?.details?.error;
  const reason =
    typeof said === "string" && said.trim()
      ? said.trim().slice(0, 200)
      : `HTTP ${error?.status}`;
  return `The site refused the note: ${reason}`;
}

// Read and decode one note; null when it cannot be read. No note text or
// error text is kept: the owner sees the path.
async function readNote(files, path) {
  try {
    const raw = await files.read(path);
    return raw === null ? null : files.decode(raw, path);
  } catch {
    return null;
  }
}

/** Enroll notes by path. A path already enrolled is skipped and left exactly
 * as it is. Answers what happened to each path, so one note that cannot be
 * read never stops the rest. */
export async function enrollPaths(engine, paths) {
  const result = { enrolled: [], skipped: [], failed: [] };
  const known = new Set(Object.values(engine.state.entries).map((e) => e.path));
  for (const path of new Set(paths)) {
    if (known.has(path)) {
      result.skipped.push({ path, reason: "Already enrolled." });
      continue;
    }
    const item = await readNote(engine.files, path);
    if (!item) {
      result.failed.push({ path, reason: "The note could not be read." });
      continue;
    }
    // A copied note never silently adopts another enrolled note's identity.
    const id = randomUUID();
    engine.state.entries[id] = {
      path,
      version: 0,
      seq: 0,
      hash: null,
      item: { ...item, id },
    };
    known.add(path);
    result.enrolled.push({ path, id });
  }
  await engine.persist();
  return result;
}

// Push one just-enrolled note and sort the answer into the result. Answers
// false when the run must stop (sign-in, network, or anything but a refusal
// of the note itself).
async function sendOne(engine, id, entry, result) {
  try {
    await engine.push(id, entry);
    (entry.version > 0 ? result.sent : result.waiting).push(entry.path);
    return true;
  } catch (error) {
    if (!refusedForGood(error)) return false;
    // Nothing of the note is on the site: take it back out of the enrolled
    // set, so it is offered again and does not hold up every later sync.
    delete engine.state.entries[id];
    await engine.persist();
    result.failed.push({ path: entry.path, reason: refusalText(error) });
    return true;
  }
}

/** Send notes just enrolled, one at a time through the same push as every
 * sync, so each gets its own answer. Only the ids given are touched, and only
 * while they are still at version 0: a note already on the site is never sent
 * again from here. A connection problem stops the run and leaves the rest
 * enrolled for the next sync. */
export async function sendEnrolled(engine, ids) {
  const result = { sent: [], failed: [], waiting: [] };
  const todo = ids
    .map((id) => [id, engine.state.entries[id]])
    .filter(([, entry]) => entry && entry.version === 0);
  if (engine.running) {
    result.waiting = todo.map(([, entry]) => entry.path);
    return result;
  }
  engine.running = true;
  try {
    for (let i = 0; i < todo.length; i++) {
      const [id, entry] = todo[i];
      if (await sendOne(engine, id, entry, result)) continue;
      result.waiting.push(...todo.slice(i).map(([, e]) => e.path));
      break;
    }
  } finally {
    engine.running = false;
  }
  return result;
}
