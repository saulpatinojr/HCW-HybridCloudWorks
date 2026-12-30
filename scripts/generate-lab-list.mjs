#!/usr/bin/env node
/**
 * Writes the lab list from the catalogue into every file that needs it.
 *
 *   node scripts/generate-lab-list.mjs           write the files
 *   node scripts/generate-lab-list.mjs --check   change nothing; exit 1 when a file is out of date
 *
 * Run it from anywhere in the repository after adding, removing or renaming
 * a lab in frontend/src/data/labs/catalogue.js, or after changing a row's
 * workspaceName, workspaceTitle, workspaceSource or status. What it writes,
 * and why, is in scripts/lib/lab-list.mjs.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGENERATE_COMMAND, generated } from './lib/lab-list.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (file) => path.join(repoRoot, file);
const read = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : '');

const checkOnly = process.argv.includes('--check');
const changed = generated(read).filter((entry) => entry.current !== entry.wanted);

for (const entry of changed) {
  if (!checkOnly) writeFileSync(at(entry.file), entry.wanted);
  console.log(`${checkOnly ? 'out of date' : 'wrote'}: ${entry.file}`);
}
if (changed.length === 0) console.log('The lab lists already match the catalogue.');
if (checkOnly && changed.length > 0) {
  console.error(`Run: ${REGENERATE_COMMAND}`);
  process.exitCode = 1;
}
