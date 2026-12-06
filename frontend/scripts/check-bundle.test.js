/**
 * check-bundle.mjs fails the build when the Doc Vault's file libraries (docx,
 * jsPDF) leave their lazy chunks. These tests build small dist folders by hand
 * in a temporary directory: one shaped like a good build, and the two bad
 * shapes it exists to catch (fflate pulled in with jsPDF, so a tools page
 * loads jsPDF; and index.html loading a lazy-only library).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LAZY_ONLY,
  UNMAPPED_LIMIT,
  checkBundle,
  entryFiles,
  packagesOf,
  staticImports,
} from './check-bundle.mjs';
import { LAZY_ONLY_PACKAGES } from './lazy-only-packages.mjs';

const made = [];
afterEach(() => {
  while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true });
});

const nm = (name) => `../../node_modules/${name}/dist/index.js`;

/** A dist folder: `chunks` maps a file name to { imports, sources }. */
function makeDist(chunks, entry = ['index-a.js']) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dvf-check-bundle-'));
  made.push(dist);
  fs.mkdirSync(path.join(dist, 'assets'));
  for (const [name, { imports = [], sources = [] }] of Object.entries(chunks)) {
    const code = imports.map((other) => `import { a } from "./${other}";`).join('\n');
    fs.writeFileSync(path.join(dist, 'assets', name), `${code}\nexport const x = 1;\n`);
    fs.writeFileSync(
      path.join(dist, 'assets', `${name}.map`),
      JSON.stringify({ version: 3, sources, mappings: '' })
    );
  }
  const tags = entry.map((name) => `<script type="module" src="/assets/${name}"></script>`);
  fs.writeFileSync(path.join(dist, 'index.html'), `<html><head>${tags.join('')}</head></html>`);
  return dist;
}

const good = () => ({
  'index-a.js': { imports: ['vendor-b.js'], sources: ['../../src/main.jsx'] },
  'vendor-b.js': { sources: [nm('react')] },
  'vendor-zip-c.js': { sources: [nm('fflate')] },
  'LandingZonePage-d.js': {
    imports: ['vendor-zip-c.js', 'vendor-b.js'],
    sources: ['../../src/pages/tools/LandingZonePage.jsx'],
  },
  'jspdf.es.min-e.js': { imports: ['vendor-zip-c.js'], sources: [nm('jspdf')] },
  'dist-f.js': { imports: ['vendor-zip-c.js'], sources: [nm('docx')] },
});

describe('check-bundle', () => {
  it('passes a build that keeps docx and jsPDF lazy and fflate alone in vendor-zip', () => {
    expect(checkBundle(makeDist(good()))).toEqual([]);
  });

  it('fails when fflate moved into the jsPDF chunk and a tools page imports it', () => {
    const chunks = good();
    delete chunks['vendor-zip-c.js'];
    chunks['vendor-jspdf-c.js'] = { sources: [nm('jspdf'), nm('fflate')] };
    chunks['LandingZonePage-d.js'].imports = ['vendor-jspdf-c.js'];
    chunks['jspdf.es.min-e.js'].imports = [];
    chunks['dist-f.js'].imports = [];
    const problems = checkBundle(makeDist(chunks));
    expect(problems).toContain('expected one vendor-zip chunk, found 0');
    expect(problems.some((line) => line.startsWith('LandingZonePage-d.js (a tools page)'))).toBe(
      true
    );
  });

  it('fails when vendor-zip holds more than fflate', () => {
    const chunks = good();
    chunks['vendor-zip-c.js'].sources.push(nm('pako'));
    expect(checkBundle(makeDist(chunks))).toEqual(['vendor-zip holds more than fflate: pako']);
  });

  it('fails when index.html reaches a lazy-only library through a static import', () => {
    const chunks = good();
    chunks['vendor-b.js'].sources.push(nm('html2canvas'));
    expect(checkBundle(makeDist(chunks))).toEqual([
      'index.html loads vendor-b.js, which holds a library meant to load only on demand',
    ]);
  });

  it('fails rather than passing silently when the build wrote no source maps', () => {
    const dist = makeDist(good());
    for (const name of fs.readdirSync(path.join(dist, 'assets'))) {
      if (name.endsWith('.map')) fs.rmSync(path.join(dist, 'assets', name));
    }
    expect(checkBundle(dist)).toContain(
      'no source maps beside the chunks, so nothing could be checked'
    );
  });

  it('fails when one large chunk has no source map, even when the others do', () => {
    const dist = makeDist(good());
    const chunkPath = path.join(dist, 'assets', 'vendor-b.js');
    fs.appendFileSync(chunkPath, `// ${'x'.repeat(UNMAPPED_LIMIT)}\n`);
    fs.rmSync(`${chunkPath}.map`);
    expect(checkBundle(dist)).toEqual([
      'vendor-b.js has no readable source map, so it could not be checked',
    ]);
  });

  it('lets by a small chunk the bundler wrote with no map, such as its runtime', () => {
    const dist = makeDist(good());
    fs.rmSync(path.join(dist, 'assets', 'vendor-b.js.map'));
    expect(checkBundle(dist)).toEqual([]);
  });

  it('fails when one chunk has a source map that cannot be read', () => {
    const dist = makeDist(good());
    fs.writeFileSync(path.join(dist, 'assets', 'vendor-b.js.map'), 'not json');
    expect(checkBundle(dist)).toEqual([
      'vendor-b.js has no readable source map, so it could not be checked',
    ]);
  });

  it('fails when index.html reaches any package vite.config.js keeps lazy', () => {
    expect(LAZY_ONLY).toEqual(LAZY_ONLY_PACKAGES);
    for (const name of ['iobuffer', 'css-line-break', 'raf', 'stackblur-canvas']) {
      const chunks = good();
      chunks['vendor-b.js'].sources.push(nm(name));
      expect(checkBundle(makeDist(chunks))).toEqual([
        'index.html loads vendor-b.js, which holds a library meant to load only on demand',
      ]);
    }
  });

  it('does not follow a dynamic import, which is the lazy load it protects', () => {
    expect([...staticImports('const m = await import("./jspdf-x.js");')]).toEqual([]);
    expect([...staticImports('import{a as b}from"./vendor-y.js";import"./side-z.js";')]).toEqual([
      'vendor-y.js',
      'side-z.js',
    ]);
  });

  it('reads scoped package names and the files index.html loads', () => {
    const { packages } = packagesOf(
      JSON.stringify({ sources: [nm('@babel/runtime'), '../../src/a.js'] })
    );
    expect([...packages]).toEqual(['@babel/runtime']);
    expect([
      ...entryFiles('<link rel="modulepreload" crossorigin href="/assets/vendor-1.js">'),
    ]).toEqual(['vendor-1.js']);
  });
});
