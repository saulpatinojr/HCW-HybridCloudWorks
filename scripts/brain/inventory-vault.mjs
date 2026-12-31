/**
 * inventory-vault.mjs: list the generated notes in the private vault and
 * suggest what each one is for (#2476, Part B, step one).
 *
 *   node scripts/brain/inventory-vault.mjs [--vault <folder>] [--out <folder>]
 *
 * It only reads the vault. It opens the generated folders (POOL_FOLDERS) and
 * `Drafts` (to find copies of a draft), and no other folder, so outreach and
 * other private folders are never opened. It writes two new files outside the
 * vault and outside this repository, which is public: `manifest-<day>.json`
 * and `categories-<day>.md`. It never writes over a file, because the
 * manifest is where the later steps record what became of each note.
 *
 * The terminal shows counts only, never a title or a path of a note.
 * How to run it: docs/runbooks/second-brain.md, "List the generated notes".
 *
 * Exit 0: done. Exit 2: could not run, and nothing was written.
 */
import '../lib/require-new-node.mjs';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { findNotes } from '../ideas/check-idea-notes.mjs';
import { REPO_ROOT, isInside, realPathOf } from '../ideas/promote-paths.mjs';
import { readNoteFile } from '../ideas/read-note-file.mjs';
import { CATEGORIES, REASONS, buildManifest, countsOf, describeNote, reportOf } from './vault-inventory.mjs';

/** The folders that hold generated notes. */
export const POOL_FOLDERS = Object.freeze(['HCW/Site', 'HCW/Notes', 'Reference']);

const OUT_FOLDER = 'HCW-vault-inventory';

const USAGE = `Usage: node scripts/brain/inventory-vault.mjs [--vault <folder>] [--out <folder>]

Lists the generated notes in your vault and suggests a category for each one.
The vault is only read. --vault may be left out when HCW_VAULT is set.
The two files go to --out, or to "${OUT_FOLDER}" in your own user folder.`;

const isFolder = (path) => Boolean(statSync(path, { throwIfNoEntry: false })?.isDirectory());

function textOf(path) {
  try {
    return readNoteFile(path).text ?? null;
  } catch {
    return null;
  }
}

/** Every note in one folder of the vault, described. A folder that is not there has none; a link is not followed. */
function notesIn(vault, folder) {
  const root = join(vault, folder);
  if (!isFolder(root)) return [];
  if (!isInside(realPathOf(root), realPathOf(vault))) throw new Error(`"${folder}" is a link to a place outside the vault`);
  return findNotes(root).map((path) => describeNote(`${folder}/${path.split(sep).join('/')}`, textOf(join(root, path))));
}

/** The folder the files go to, or an error: never inside the public repository, and never inside the vault. */
function checkedOut(out, vault, repoRoot) {
  const real = realPathOf(out);
  if (isInside(real, realPathOf(repoRoot))) throw new Error('the list holds private titles, so it is never written inside this repository, which is public');
  if (isInside(real, realPathOf(vault))) throw new Error('the list is not written inside the vault, so that it cannot be synced as a note');
  return real;
}

/**
 * Read the vault and write the two files.
 *
 * @returns {{ manifest: object, files: string[] }}
 */
export function runInventory({ vault, out, now = new Date(), repoRoot = REPO_ROOT }) {
  if (!isFolder(vault)) throw new Error('the vault folder is not there');
  const target = checkedOut(out, vault, repoRoot);
  const pool = POOL_FOLDERS.flatMap((folder) => notesIn(vault, folder));
  if (!pool.length) throw new Error(`no generated notes were found in ${POOL_FOLDERS.join(', ')}. Is this the vault?`);
  const manifest = buildManifest(pool, notesIn(vault, 'Drafts'), { madeAt: now.toISOString() });
  const day = manifest.madeAt.slice(0, 10);
  const files = [`manifest-${day}.json`, `categories-${day}.md`].map((name) => join(target, name));
  const taken = files.find((file) => statSync(file, { throwIfNoEntry: false }));
  if (taken) throw new Error(`"${taken}" is there already and is not written over. Move it, or give another folder with --out`);
  mkdirSync(target, { recursive: true });
  writeFileSync(files[0], `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(files[1], reportOf(manifest), { flag: 'wx' });
  return { manifest, files };
}

/** What the terminal shows: counts, and where the files are. */
export function summaryOf({ manifest, files }) {
  const counts = countsOf(manifest);
  const lines = [`${manifest.entries.length} generated notes. ${manifest.leftOutAsPrivate} outreach or private notes left out.`];
  for (const [category, about] of Object.entries(CATEGORIES)) {
    const rows = counts.filter(([name]) => name === category);
    if (!rows.length) continue;
    lines.push('', `${rows.reduce((sum, [, , count]) => sum + count, 0)}  ${about}`);
    for (const [, reason, count] of rows) lines.push(`      ${count}  ${REASONS[reason]}`);
  }
  return [...lines, '', 'Nothing in the vault was changed. The full list is in:', ...files.map((file) => `  ${file}`)].join('\n');
}

function main(argv, env) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { vault: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
    const vault = values.vault || env.HCW_VAULT;
    if (values.help || !vault) {
      console.log(values.help ? USAGE : `No vault was given.\n\n${USAGE}`);
      return values.help ? 0 : 2;
    }
    const out = values.out || join(homedir(), OUT_FOLDER);
    console.log(summaryOf(runInventory({ vault: resolve(vault), out: resolve(out) })));
    return 0;
  } catch (error) {
    console.error(`Could not make the list: ${error.message}.`);
    return 2;
  }
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2), process.env));
}
