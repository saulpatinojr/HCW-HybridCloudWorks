/**
 * A newer Kubernetes line, and whether the lab can move to it yet (see
 * lab-pin-image-tools.mjs, kubectlBump). kubectl and the schemas kubeconform
 * checks against (KUBERNETES_JSON_SCHEMA_* in lab-image/versions.env) sit on
 * one line, so the line can move only once kubernetes-json-schema has a
 * folder for it (#1323, #2196).
 */
import { lineOf } from './lab-pin-ansible-core.mjs';

/**
 * The schema publisher's top folder, read through the GitHub API this job
 * already uses for kubeconform's and Helm's releases, so no new host is reached.
 */
export const SCHEMA_TREE_URL = 'https://api.github.com/repos/yannh/kubernetes-json-schema/git/trees/master';

const LABEL = 'Kubernetes release line';

/**
 * The publisher's folders for a Kubernetes line, in the same flavour as the
 * pinned KUBERNETES_JSON_SCHEMA_DIR (`v1.38.0-standalone-strict` is the
 * `-standalone-strict` flavour of 1.38.0). Throws when the pin does not have
 * that shape, or the folder list cannot be read whole, so neither is ever
 * taken as "not published".
 */
export async function schemaDirsFor(line, pinnedDir, http) {
  // The flavour is read from the pin, never assumed: a missing or unreadable
  // pin throws, so the week takes the note path instead of looking clean.
  const flavour = /^v\d+\.\d+\.\d+(-[a-z]+(?:-[a-z]+)*)$/.exec(pinnedDir ?? '')?.[1];
  if (!flavour) throw new Error(`KUBERNETES_JSON_SCHEMA_DIR is ${pinnedDir ? `"${pinnedDir}"` : 'not set'}, not v<major>.<minor>.<patch>-<flavour>, so the schema folder to look for is not known`);
  const tree = await http.json(SCHEMA_TREE_URL);
  // Only an answer that says outright it is whole (`truncated: false`) can
  // show a folder is missing; anything else is a week the run cannot judge.
  if (!Array.isArray(tree?.tree) || tree.truncated !== false) throw new Error(`${SCHEMA_TREE_URL} did not list the whole folder`);
  const prefix = `v${line}.`;
  const isLineDir = (path) =>
    path.startsWith(prefix) && path.endsWith(flavour) && /^\d+$/.test(path.slice(prefix.length, path.length - flavour.length));
  return tree.tree.filter((e) => e?.type === 'tree' && isLineDir(String(e.path ?? ''))).map((e) => e.path);
}

/**
 * What the weekly run says about a newer line: `{ kind: 'note' }` once the
 * publisher has a folder for it (a person moves the line), or when the
 * publisher could not be read (a week it could not judge is never clean);
 * `{ kind: 'waiting' }` while it has none, which the run prints but which does
 * not keep the week from being clean.
 */
export async function newLineReport({ pinned, newest, schemaDir, http }) {
  const line = lineOf(pinned);
  const newLine = lineOf(newest);
  const start = `Kubernetes ${newest} starts the ${newLine} line`;
  const move = `kubectl stays on ${line} until the line is moved by hand. Move KUBECTL_VERSION, KUBECTL_SHA256 and the three KUBERNETES_JSON_SCHEMA_ lines in one pull request (lab-image/README.md, "Kubernetes schemas"); a test fails when they sit on different lines`;
  const entry = (reason) => ({ label: LABEL, from: pinned, to: newest, reason });
  let dirs;
  try {
    dirs = await schemaDirsFor(newLine, schemaDir, http);
  } catch (error) {
    const why = error?.message || String(error);
    return { kind: 'note', entry: entry(`${start}, and the schema publisher kubernetes-json-schema could not be read to say whether it has the ${newLine} schemas (${why}). ${move}`) };
  }
  if (dirs.length > 0) return { kind: 'note', entry: entry(`${start}, and kubernetes-json-schema now has ${dirs.join(', ')}, so ${move}`) };
  return {
    kind: 'waiting',
    entry: entry(
      `${start}, but waits on kubernetes-json-schema: it has no v${newLine}.* schema folder yet, and kubectl moves only together with the schemas kubeconform checks against. Nothing to do until it does; the weekly run raises this as a note the week the folder appears`
    ),
  };
}
