/**
 * Write the server's short list of built-in designs and labs
 * (functions/src/lib/cms/built-in-records.js) from the website's own data.
 *
 * Run it in `frontend/` after adding, renaming or moving a built-in design
 * or a lab:
 *
 *   node scripts/write-built-in-records.mjs
 *
 * The data is read through Vite, the build tool, because the lab catalogue
 * imports by the `@/` alias and the design list is gathered with
 * `import.meta.glob`, neither of which plain Node understands. Nothing is
 * served: Vite is started only to load one module, then closed.
 * src/data/builtInRecordIndex.test.js fails when the file is out of date.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(FRONTEND, '..', 'functions', 'src', 'lib', 'cms', 'built-in-records.js');

const vite = await createServer({
  root: FRONTEND,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
});
try {
  const { builtInRecordsFileText } = await vite.ssrLoadModule('/src/data/builtInRecordIndex.js');
  writeFileSync(TARGET, builtInRecordsFileText(), 'utf8');
  console.log('Wrote functions/src/lib/cms/built-in-records.js');
} finally {
  await vite.close();
}
