/**
 * The build keeps the Doc Vault's file libraries off every other page.
 *
 * WHY. The Doc Vault's Download .docx and Download .pdf load two large
 * libraries (docx and jsPDF, about 700 kB together) behind a dynamic import,
 * on the button only. Chunking decides whether that holds: on 2026-12-05 a
 * named chunk for jsPDF pulled fflate in with it, fflate left `vendor-zip`,
 * and the public Landing Zone Builder, which zips its files with fflate,
 * started downloading all of jsPDF. Nothing failed; the page was just
 * heavier. This gate fails the build when that kind of move happens again.
 *
 * WHAT IT CHECKS, after every build (`postbuild`, so CI's frontend build runs
 * it), from the files in dist and their source maps (the build writes hidden
 * maps beside each chunk):
 *   0. Every chunk has a source map that can be read (a chunk of at most
 *      4 kB the bundler wrote with no map, such as its runtime, is let by).
 *   1. `vendor-zip` exists and holds fflate and nothing else.
 *   2. Nothing `index.html` loads, or anything those files import statically,
 *      holds a lazy-only library (scripts/lazy-only-packages.mjs: docx,
 *      jsPDF and what they use).
 *   3. No chunk built from `src/pages/tools/` imports, statically, a chunk
 *      that holds docx or jsPDF.
 * A dynamic `import()` is not followed: that is the lazy load this protects.
 *
 * Run: node scripts/check-bundle.mjs [distDir]   (default: dist)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAZY_ONLY_PACKAGES } from './lazy-only-packages.mjs';

/** Every package that loads only on demand, the same list vite.config.js keeps out of the vendor chunks. */
export const LAZY_ONLY = LAZY_ONLY_PACKAGES;
export const FILE_LIBRARIES = ['docx', 'jspdf'];

/**
 * The packages a chunk is built from, read from its source map. `readable` is
 * false when the map is not JSON with a list of sources, so nothing about
 * the chunk is known.
 */
export function packagesOf(mapText) {
  const out = new Set();
  let sources;
  try {
    sources = JSON.parse(mapText).sources;
  } catch {
    sources = null;
  }
  if (!Array.isArray(sources)) return { packages: out, sources: [], readable: false };
  for (const source of sources) {
    const at = source.lastIndexOf('node_modules/');
    if (at < 0) continue;
    const parts = source.slice(at + 'node_modules/'.length).split('/');
    out.add(parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]);
  }
  return { packages: out, sources, readable: true };
}

/** The chunks a chunk imports statically (`import … from "./x.js"`, `import "./x.js"`). */
export function staticImports(code) {
  const found = new Set();
  const pattern = /(?:\bimport|\bexport)\s*(?:[\w$*{}\s,]*?\bfrom\s*)?["']\.\/([^"']+\.js)["']/g;
  for (const match of code.matchAll(pattern)) found.add(match[1]);
  return found;
}

/** The files `index.html` loads: its module scripts and its modulepreloads. */
export function entryFiles(html) {
  const found = new Set();
  const pattern = /<(?:script|link)\b[^>]*?(?:src|href)=["']\/?assets\/([^"']+\.js)["'][^>]*>/g;
  for (const match of html.matchAll(pattern)) found.add(match[1]);
  return found;
}

const NO_MAP = { packages: new Set(), sources: [], readable: false, missing: true };

/**
 * The largest chunk that may have no source map: the bundler writes none for
 * the few it makes itself (its runtime, its preload helper, a one-line
 * re-export), which hold no package. docx and jsPDF are hundreds of kB, so a
 * larger chunk with no map is a chunk that could not be checked.
 */
export const UNMAPPED_LIMIT = 4096;

/** Each chunk in `assets` by file name: what it imports statically, and its packages and sources. */
function readChunks(assets, files) {
  const chunk = new Map();
  for (const name of files) {
    const code = fs.readFileSync(path.join(assets, name), 'utf8');
    const mapPath = path.join(assets, `${name}.map`);
    const map = fs.existsSync(mapPath) ? packagesOf(fs.readFileSync(mapPath, 'utf8')) : NO_MAP;
    chunk.set(name, { imports: staticImports(code), size: Buffer.byteLength(code), ...map });
  }
  return chunk;
}

/** Every chunk `start` reaches through static imports, `start` included. */
function closureOf(chunk, start) {
  const seen = new Set();
  const queue = [...start];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name) || !chunk.has(name)) continue;
    seen.add(name);
    queue.push(...chunk.get(name).imports);
  }
  return seen;
}

/** The chunks among `names` that hold any of `libraries`. */
const holdingOf = (chunk, names, libraries) =>
  [...names].filter((name) => libraries.some((lib) => chunk.get(name)?.packages.has(lib)));

/** May this chunk go unread? Only a small one the bundler wrote with no map at all. */
const unmappedButSmall = (info) => info.missing && info.size <= UNMAPPED_LIMIT;

/**
 * 0. Every chunk has a source map that can be read, without which nothing
 * below can see its packages: a chunk that cannot be read fails the build
 * rather than passing unseen. A map that is there but unreadable always
 * fails; a missing one only on a chunk larger than UNMAPPED_LIMIT.
 */
function mapProblems({ chunk }) {
  const unread = [...chunk].filter(([, info]) => !info.readable);
  if (unread.length === chunk.size) {
    return ['no source maps beside the chunks, so nothing could be checked'];
  }
  return unread
    .filter(([, info]) => !unmappedButSmall(info))
    .map(([name]) => `${name} has no readable source map, so it could not be checked`);
}

/** 1. `vendor-zip` exists and holds fflate and nothing else. */
function zipProblems({ chunk, files }) {
  const zip = files.filter((name) => /^vendor-zip-[\w-]+\.js$/.test(name));
  if (zip.length !== 1) return [`expected one vendor-zip chunk, found ${zip.length}`];
  const others = [...chunk.get(zip[0]).packages].filter((name) => name !== 'fflate');
  return others.length ? [`vendor-zip holds more than fflate: ${others.join(', ')}`] : [];
}

/** 2. Nothing index.html loads, or what that imports statically, holds a lazy-only library. */
function entryProblems({ chunk, html }) {
  const entry = closureOf(chunk, entryFiles(html));
  return holdingOf(chunk, entry, LAZY_ONLY).map(
    (name) => `index.html loads ${name}, which holds a library meant to load only on demand`
  );
}

/** 3. No chunk built from src/pages/tools/ imports, statically, a chunk holding docx or jsPDF. */
function toolsProblems({ chunk }) {
  const problems = [];
  for (const [name, info] of chunk) {
    if (!info.sources.some((source) => source.includes('src/pages/tools/'))) continue;
    for (const heavy of holdingOf(chunk, closureOf(chunk, [name]), FILE_LIBRARIES)) {
      problems.push(`${name} (a tools page) imports ${heavy}, which holds docx or jsPDF`);
    }
  }
  return problems;
}

const BUNDLE_CHECKS = [mapProblems, zipProblems, entryProblems, toolsProblems];

/**
 * Every problem with the build in `dist`, as sentences; empty when it is fine.
 * @param {string} dist
 */
export function checkBundle(dist) {
  const assets = path.join(dist, 'assets');
  const files = fs.readdirSync(assets).filter((name) => name.endsWith('.js'));
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const build = { html, files, chunk: readChunks(assets, files) };
  return BUNDLE_CHECKS.flatMap((check) => check(build));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const problems = checkBundle(dist);
  if (problems.length) {
    console.error(`check-bundle: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(
    'check-bundle: the file libraries load only on demand; vendor-zip holds only fflate.'
  );
}
