/**
 * The lab list, written from the catalogue into every file that needs it.
 *
 * WHY. A lab's id used to be typed by hand in nine places, and one of them
 * had already drifted (the visitor workspace names). Now the catalogue
 * (frontend/src/data/labs/catalogue.js) is the one place a lab is declared,
 * and `node scripts/generate-lab-list.mjs` writes the rest:
 *
 *   - the workspace template's lab map, its option list and its id pattern
 *     (lab-host/coder/templates/hcw-lab/main.tf);
 *   - the launcher's workspace map (lab-host/coder/launcher/launcher-config.js);
 *   - the server's visitor workspace map (functions/src/lib/labs/visitor-model.js);
 *   - a plain list beside the catalogue (labList.generated.json) that the
 *     catalogue's own test holds the rows to.
 *
 * HOW. Each of the first three files keeps its list between two comment
 * lines, `BEGIN GENERATED <name>` and `END GENERATED <name>`. The script
 * replaces only what is between them, so nothing else in the file moves, no
 * new file has to be copied to the lab host, and the server still imports
 * nothing from outside its own folder. scripts/lab-list.test.mjs writes
 * every list again in memory and fails when a checked-in one differs.
 *
 * Everything here works on text it is given, so a test can hand it a changed
 * catalogue (a made-up lab) and read what would be written.
 *
 * WHAT IS STILL TYPED BY HAND for a new lab: its catalogue row, and under
 * lab-image/ its setup script and one line of the image smoke test's list.
 * Those two are out of this script's reach on purpose: a change under
 * lab-image/ publishes an image. A lab marked `available` also needs its
 * entry in labNeeds.js, which is a second declaration on purpose: the dry
 * run compares what a lab says it needs with what the image has.
 */

/** The command that writes every list again; every failure message names it. */
export const REGENERATE_COMMAND = 'node scripts/generate-lab-list.mjs';

export const CATALOGUE_FILE = 'frontend/src/data/labs/catalogue.js';
export const LIST_FILE = 'frontend/src/data/labs/labList.generated.json';
export const TEMPLATE_FILE = 'lab-host/coder/templates/hcw-lab/main.tf';
export const LAUNCHER_FILE = 'lab-host/coder/launcher/launcher-config.js';
export const VISITOR_FILE = 'functions/src/lib/labs/visitor-model.js';

/**
 * The visitor workspace names that differ from the catalogue's. They were
 * typed by hand before this script existed and had drifted from the
 * launcher's for these five labs. They are kept as they were, so that this
 * change alters no name the server already uses; a new lab gets the
 * catalogue's name. Whether to drop these five is the owner's decision
 * (docs/architecture/labs-host.md, "Adding a lab").
 */
export const LEGACY_VISITOR_NAMES = Object.freeze({
  'defender-wsl-plugin-walkthrough': 'lab-dwsl',
  'aws-transit-gateway-walkthrough': 'lab-tgw',
  'gcp-shared-vpc-walkthrough': 'lab-gsvpc',
  'vmware-hcx-migration-walkthrough': 'lab-hcx',
  'docker-sandbox-agent-walkthrough': 'lab-dsba',
});

/**
 * What each field of a row may hold. Every value is written into Terraform
 * and JavaScript strings as it is, so none may carry a quote, a backslash or
 * a `$`.
 */
const FIELD_SHAPES = Object.freeze({
  workspaceName: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  workspaceTitle: /^[A-Za-z0-9][A-Za-z0-9 .,()&+-]*$/,
  workspaceSource: /^([a-z0-9_-]+(\/[a-z0-9_-]+)*)?$/,
  status: /^(available|coming)$/,
});

function rowField(id, chunk, field) {
  const found = chunk.match(new RegExp(`^ {4}${field}: '([^'\\n]*)',$`, 'm'));
  if (!found) {
    throw new Error(`${CATALOGUE_FILE}: the row "${id}" has no ${field}: '...' line the lab list can read`);
  }
  if (!FIELD_SHAPES[field].test(found[1])) {
    throw new Error(`${CATALOGUE_FILE}: the row "${id}" has a ${field} the lab list cannot write: "${found[1]}"`);
  }
  return found[1];
}

/** The text of the catalogue's `labs` list, from its opening line to the `]);` that closes it. */
function labsBlock(catalogue) {
  const block = catalogue.match(/^export const labs = Object\.freeze\(\[\n([\s\S]*?)^\]\);$/m);
  if (!block) {
    throw new Error(`${CATALOGUE_FILE}: no "export const labs = Object.freeze([" list the lab list can read`);
  }
  return block[1];
}

/**
 * Every row of the catalogue, in the catalogue's order, read from its source
 * text: `{ id, workspaceName, workspaceTitle, workspaceSource, status }`.
 * The text is read, not imported, because the catalogue imports the site's
 * own modules, which only the site's build can resolve. The catalogue's test
 * holds what is read here to the real rows.
 *
 * A row is found by its `id: '...'` line. The rows found are held to the
 * number of rows the list opens (`Object.freeze({` lines), so a row whose id
 * line is written another way stops the script with a message. Without that
 * it would be left out, every list would be written without it, and the
 * checks would pass on the shorter lists.
 */
export function catalogueRows(catalogue) {
  const block = labsBlock(catalogue);
  const opened = [...block.matchAll(/^ {2}Object\.freeze\(\{$/gm)].length;
  const starts = [...block.matchAll(/^ {4}id: '([a-z0-9]+(?:-[a-z0-9]+)*)',$/gm)];
  if (starts.length !== opened) {
    throw new Error(
      `${CATALOGUE_FILE}: the labs list opens ${opened} rows and ${starts.length} of them have an id: '...' line the lab list can read`
    );
  }
  return starts.map((start, index) => {
    const chunk = block.slice(start.index, starts[index + 1]?.index ?? block.length);
    const id = start[1];
    return {
      id,
      ...Object.fromEntries(Object.keys(FIELD_SHAPES).map((field) => [field, rowField(id, chunk, field)])),
    };
  });
}

/** The same rows with the visitor workspace name each one gets. */
export function labList(rows) {
  return rows.map((row) => ({ ...row, visitorWorkspaceName: LEGACY_VISITOR_NAMES[row.id] ?? row.workspaceName }));
}

/**
 * The order the template, the launcher and the server list the labs in: the
 * available ones first, then the rest, each group in the catalogue's order.
 * It is the order those files already had.
 */
export function listedOrder(list) {
  const available = list.filter((lab) => lab.status === 'available');
  return [...available, ...list.filter((lab) => lab.status !== 'available')];
}

const lines = (rows) => rows.join('\n');

const templateMap = (list) =>
  lines(
    listedOrder(list).flatMap((lab) => [
      `    "${lab.id}" = {`,
      `      title  = "${lab.workspaceTitle}"`,
      `      source = "${lab.workspaceSource}"`,
      '    }',
    ])
  );

const templateOptions = (list) =>
  lines(
    listedOrder(list).flatMap((lab) => [
      '  option {',
      `    name  = "${lab.workspaceTitle}"`,
      `    value = "${lab.id}"`,
      '  }',
    ])
  );

function templateValidation(list) {
  const ids = listedOrder(list).map((lab) => lab.id);
  return lines([
    `    regex = "^(${ids.join('|')})$"`,
    `    error = "lab must be one of the catalogue ids: ${ids.join(', ')}."`,
  ]);
}

const workspaceMap = (field) => (list) =>
  lines(listedOrder(list).map((lab) => `  '${lab.id}': '${lab[field]}',`));

const listJson = (list) =>
  `${JSON.stringify(
    {
      note: `Written by ${REGENERATE_COMMAND} from catalogue.js. Do not edit by hand.`,
      labs: list,
    },
    null,
    2
  )}\n`;

/**
 * Every file the script writes. `whole` writes the file; `regions` replaces
 * what is between each pair of marker lines, which start with `comment`.
 */
export const TARGETS = Object.freeze([
  { file: LIST_FILE, whole: listJson },
  {
    file: TEMPLATE_FILE,
    comment: '#',
    regions: { 'lab-map': templateMap, 'lab-options': templateOptions, 'lab-validation': templateValidation },
  },
  { file: LAUNCHER_FILE, comment: '//', regions: { 'lab-workspaces': workspaceMap('workspaceName') } },
  { file: VISITOR_FILE, comment: '//', regions: { 'lab-workspaces': workspaceMap('visitorWorkspaceName') } },
]);

/** How many lines of `text` are the BEGIN (or END) marker line of `name`. */
const markerLines = (text, comment, edge, name) =>
  [...text.matchAll(new RegExp(`^[ \\t]*${comment} ${edge} GENERATED ${name}(?![\\w-])[^\\n]*$`, 'gm'))].length;

/**
 * `text` with what is between the two marker lines of `name` replaced by
 * `body`. The file must have exactly one BEGIN line and one END line for the
 * name, the BEGIN first. Anything else stops the script: with a marker
 * missing nothing could be written, and with one twice the lines between the
 * wrong pair would be replaced.
 */
export function replaceRegion(text, { file, comment, name, body }) {
  const begins = markerLines(text, comment, 'BEGIN', name);
  const ends = markerLines(text, comment, 'END', name);
  const region = new RegExp(
    `^([ \\t]*${comment} BEGIN GENERATED ${name}(?![\\w-])[^\\n]*\\n)[\\s\\S]*?^([ \\t]*${comment} END GENERATED ${name}$)`,
    'm'
  );
  if (begins !== 1 || ends !== 1 || !region.test(text)) {
    throw new Error(
      `${file}: needs exactly one "${comment} BEGIN GENERATED ${name}" line and, after it, one "${comment} END GENERATED ${name}" line; found ${begins} and ${ends}`
    );
  }
  return text.replace(region, (whole, begin, end) => `${begin}${body}\n${end}`);
}

/** What `target`'s file should hold for this list, given what it holds now. */
export function written(target, current, list) {
  if (target.whole) return target.whole(list);
  return Object.entries(target.regions).reduce(
    (text, [name, render]) => replaceRegion(text, { file: target.file, comment: target.comment, name, body: render(list) }),
    current
  );
}

/**
 * Every file as the script would write it: `[{ file, current, wanted }]`.
 * `read(file)` gives a file's text, or '' for one that is not there yet.
 */
export function generated(read, catalogue = read(CATALOGUE_FILE)) {
  const list = labList(catalogueRows(catalogue));
  return TARGETS.map((target) => {
    const current = read(target.file);
    return { file: target.file, current, wanted: written(target, current, list) };
  });
}

/** One plain sentence for each file whose checked-in list is not what the catalogue gives. */
export function staleProblems(read, catalogue) {
  return generated(read, catalogue)
    .filter((entry) => entry.current !== entry.wanted)
    .map((entry) => `${entry.file}: its lab list is not what the catalogue gives. Run: ${REGENERATE_COMMAND}`);
}
