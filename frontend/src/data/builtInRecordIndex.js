/**
 * The built-in designs and the labs, as the short list the server keeps of
 * them.
 *
 * WHY. The designs kept in the repository (each provider's
 * `architecture-blueprints.js`) and the labs (`data/labs/catalogue.js`) are
 * code in this half of the repository. The server cannot read them when it
 * runs, so it could not offer them in a record picker or name one that a
 * piece of content points at. It keeps a small copy instead: for each one
 * its id, its title, its provider and its address on the site, in
 * functions/src/lib/cms/built-in-records.js.
 *
 * That file is written from the two functions below by
 * `node scripts/write-built-in-records.mjs` (run in `frontend/`), and
 * builtInRecordIndex.test.js fails when the file and these functions
 * differ. So a design or a lab that is added, renamed or moved here is
 * followed by running that script, in the same pull request.
 *
 * Only what a visitor can already read is copied: a title and an address.
 * A lab that is not open yet (`coming`) is listed with that status, so the
 * server can name it and can keep it out of every list a visitor reads.
 */
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { labPanePath, labs, primaryProvider } from '@/data/labs/catalogue';
import { routes } from '@/lib/routeFactory';

/** A built-in design's id on the server: its provider and its slug, which together are its address. */
export const designRecordId = (provider, slug) => `${provider}:${slug}`;

/** Every built-in design, providers in name order and designs in file order. */
export function builtInDesigns() {
  return Object.entries(BLUEPRINTS_BY_PROVIDER).flatMap(([provider, designs]) =>
    designs.map((design) => ({
      id: designRecordId(provider, design.slug),
      title: design.title,
      provider,
      path: `${routes.architectureDesigns(provider)}/${design.slug}`,
    }))
  );
}

/** Every lab in the catalogue, in catalogue order, with whether it is open. */
export function builtInLabs() {
  return labs.map((lab) => ({
    id: lab.id,
    title: lab.title,
    providers: [...lab.providers],
    status: lab.status,
    path: labPanePath(primaryProvider(lab), lab.id),
  }));
}

const HEADER = `/**
 * built-in-records.js: the designs and labs that are kept as code in the
 * website's half of the repository, as a short list the server can read.
 *
 * WRITTEN BY A SCRIPT. Do not edit it by hand. It is written from
 * frontend/src/data/builtInRecordIndex.js by
 * \`node scripts/write-built-in-records.mjs\`, run in \`frontend/\`, and
 * frontend/src/data/builtInRecordIndex.test.js fails when the two differ.
 *
 * Each design: its id (\`<provider>:<slug>\`), title, provider and the path
 * of its page. Each lab: its id, title, the provider hubs it is listed
 * under, whether it is open (\`available\`) or not yet (\`coming\`), and the
 * path of its page. record-sources/readers.js turns them into picker rows.
 *
 * This file imports nothing, so the website's tests can read it.
 */
`;

const listed = (name, entries) =>
  `export const ${name} = Object.freeze([\n${entries
    .map((entry) => `  Object.freeze(${JSON.stringify(entry)}),\n`)
    .join('')}]);\n`;

/** The whole text of the server's file, as the script writes it and the test expects it. */
export function builtInRecordsFileText() {
  return [
    HEADER,
    listed('BUILT_IN_DESIGNS', builtInDesigns()),
    listed('BUILT_IN_LABS', builtInLabs()),
  ].join('\n');
}
