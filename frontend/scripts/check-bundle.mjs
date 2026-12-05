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
 *   1. `vendor-zip` exists and holds fflate and nothing else.
 *   2. Nothing `index.html` loads, or anything those files import statically,
 *      holds a lazy-only library (docx, jsPDF and jsPDF's optional imports).
 *   3. No chunk built from `src/pages/tools/` imports, statically, a chunk
 *      that holds docx or jsPDF.
 * A dynamic `import()` is not followed: that is the lazy load this protects.
 *
 * Run: node scripts/check-bundle.mjs [distDir]   (default: dist)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAZY_ONLY = ['docx', 'jspdf', 'html2canvas', 'canvg', 'core-js', 'fast-png', 'pako'];
export const FILE_LIBRARIES = ['docx', 'jspdf'];

/** The packages a chunk is built from, read from its source map; an empty set when it has none. */
export function packagesOf(mapText) {
  const out = new Set();
  let sources = [];
  try {
    sources = JSON.parse(mapText).sources ?? [];
  } catch {
    return { packages: out, sources: [] };
  }
  for (const source of sources) {
    const at = source.lastIndexOf('node_modules/');
    if (at < 0) continue;
    const parts = source.slice(at + 'node_modules/'.length).split('/');
    out.add(parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]);
  }
  return { packages: out, sources };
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

/**
 * Every problem with the build in `dist`, as sentences; empty when it is fine.
 * @param {string} dist
 */
export function checkBundle(dist) {
  const assets = path.join(dist, 'assets');
  const files = fs.readdirSync(assets).filter((name) => name.endsWith('.js'));
  const chunk = new Map();
  for (const name of files) {
    const code = fs.readFileSync(path.join(assets, name), 'utf8');
    const mapPath = path.join(assets, `${name}.map`);
    const map = fs.existsSync(mapPath)
      ? packagesOf(fs.readFileSync(mapPath, 'utf8'))
      : { packages: new Set(), sources: [] };
    chunk.set(name, { imports: staticImports(code), ...map });
  }
  const closure = (start) => {
    const seen = new Set();
    const queue = [...start];
    while (queue.length) {
      const name = queue.pop();
      if (seen.has(name) || !chunk.has(name)) continue;
      seen.add(name);
      queue.push(...chunk.get(name).imports);
    }
    return seen;
  };
  const holding = (names, libraries) =>
    [...names].filter((name) => libraries.some((lib) => chunk.get(name)?.packages.has(lib)));

  const problems = [];
  if (![...chunk.values()].some((info) => info.sources.length)) {
    problems.push('no source maps beside the chunks, so nothing could be checked');
  }
  const zip = files.filter((name) => /^vendor-zip-[\w-]+\.js$/.test(name));
  if (zip.length !== 1) {
    problems.push(`expected one vendor-zip chunk, found ${zip.length}`);
  } else {
    const others = [...chunk.get(zip[0]).packages].filter((name) => name !== 'fflate');
    if (others.length) problems.push(`vendor-zip holds more than fflate: ${others.join(', ')}`);
  }

  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const entry = closure(entryFiles(html));
  for (const name of holding(entry, LAZY_ONLY)) {
    problems.push(`index.html loads ${name}, which holds a library meant to load only on demand`);
  }

  for (const [name, info] of chunk) {
    if (!info.sources.some((source) => source.includes('src/pages/tools/'))) continue;
    for (const heavy of holding(closure([name]), FILE_LIBRARIES)) {
      problems.push(`${name} (a tools page) imports ${heavy}, which holds docx or jsPDF`);
    }
  }
  return problems;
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
