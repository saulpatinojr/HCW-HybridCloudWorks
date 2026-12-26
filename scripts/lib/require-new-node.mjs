/**
 * Stops a script that was started on a Node.js too old to run it.
 *
 * The scripts here decide "was I started directly?" with import.meta.main,
 * Node's own flag (true in the file node was started with, false in a file
 * that was imported). Node.js only has the flag from 24.2.0, and from 22.18.0
 * in the 22 line (https://nodejs.org/api/esm.html#importmetamain). On an older
 * Node.js it is undefined, so `if (import.meta.main)` is never true: the
 * script runs nothing, prints nothing and ends with exit 0, which a person or
 * a workflow reads as "all clear".
 *
 * A script takes this check with one line, and keeps its own guard as it is:
 *
 *   import './lib/require-new-node.mjs';
 *
 * Importing this file is the check. It looks for the flag itself, not at the
 * version number, so it cannot disagree with what Node.js really has. With the
 * flag present it does nothing. Without it, it says so and ends with exit 1.
 *
 * On a Node.js that old, a file that was started cannot be told from one that
 * was only imported, so both are stopped: a script that carries this line does
 * not load there at all, in a test either. That is meant. Every package here
 * asks for the version in NEEDED or newer.
 *
 * The website's build scripts (frontend/scripts) import this same file, as
 * '../../scripts/lib/require-new-node.mjs', so there is one copy of the code.
 *
 * A script in any other folder does not import it. Such a file may be copied
 * or deployed without scripts/ (the server code, an agent, a role's helper),
 * and there the import would fail. It has the check written into the file
 * itself instead; copy the block from scripts/addons/check-guide-drift.mjs.
 * Two scripts do that today: lab-images.mjs, which the lab_images role keeps
 * inside the role with everything else it needs, and check-guide-drift.mjs,
 * which the add-on repositories fetch with only its two neighbours.
 *
 * lib/entrypoint-form.mjs is the rule that decides which form a file takes,
 * and how to let a new folder import. check-entrypoint-form.mjs holds every
 * script git tracks to it, in any folder, on every pull request.
 */

import { writeSync } from 'node:fs';

/** The Node.js this repository asks for (engines.node in package.json; a test holds the two together). */
export const NEEDED = '26.13';

/**
 * The sentence to stop with, or '' when this Node.js has the flag.
 * @param {{ main?: unknown }} meta a module's import.meta
 * @param {string} version the Node.js version found, as process.version gives it
 */
export function tooOldMessage(meta, version) {
  if (typeof meta.main === 'boolean') return '';
  return `This Node.js (${version}) is too old to run this script: it needs Node.js ${NEEDED} or newer. Nothing was run.`;
}

const message = tooOldMessage(import.meta, process.version);
if (message) {
  // writeSync(2, ...) writes to standard error and waits until it is written. process.stderr.write can still be
  // on its way when process.exit ends the program (https://nodejs.org/api/process.html#a-note-on-process-io),
  // and then the message would be lost.
  try {
    writeSync(2, `${message}\n`);
  } catch {
    process.stderr.write(`${message}\n`);
  }
  process.exit(1);
}
