/**
 * The lab dry run: can each available lab's steps be done in its workspace?
 * Used by scripts/lab-dry-run.test.mjs. It exists because a review in
 * December 2026 found labs whose steps named tools or files the lab image
 * did not contain.
 *
 * Everything here works on text the test has already read, so each function
 * can be given a changed copy to prove that it fails when it should. Every
 * check returns a list of plain sentences, one for each thing that is wrong,
 * and each sentence names the lab and the missing thing. An empty list means
 * the check passed.
 *
 * What a lab needs is declared in frontend/src/data/labs/labNeeds.js. What
 * the workspace has is read from four places:
 *
 *   - the tool list: the programs lab-image/smoke.sh proves in the built
 *     image, plus the ones the Dockerfile links beside them;
 *   - the provider mirror (the image's offline copy of the Terraform
 *     plug-ins): the list the Dockerfile's `mirror` stage builds, at the
 *     versions lab-image/versions.env pins;
 *   - the offline module copies: every AVM_<NAME>_VERSION in versions.env;
 *   - the lab's folder: the path in this repository the workspace template
 *     names as the lab's `source`, as git tracks it, or, for a lab with no
 *     source, the files its setup script writes.
 */
import { parseVersion, satisfies } from '../../frontend/src/lib/landingZone/tfConstraints.js';

/** The value of every `NAME=value` line of versions.env. */
export function envPins(versionsEnv) {
  return Object.fromEntries(
    [...versionsEnv.matchAll(/^([A-Z][A-Z0-9_]*)=(\S*)$/gm)].map(([, name, value]) => [name, value])
  );
}

/** Each lab row of the catalogue, as `{ id, status }`, read from its source text. */
export function catalogueLabs(catalogue) {
  const rows = catalogue.matchAll(/^ {4}id: '([a-z0-9-]+)',$[\s\S]*?^ {4}status: '([a-z]+)',$/gm);
  return [...rows].map(([, id, status]) => ({ id, status }));
}

/**
 * Every Terraform plug-in a runner sample of the catalogue asks for, whatever
 * its lab's status: `{ asked: [{ sample, source, version }], unread }`. A
 * sample is a `const NAME_SAMPLE = md([...])` list of one-line strings.
 * `unread` names each sample with a `source =` line that is neither a plug-in
 * followed by its version nor a module (a module address has two slashes),
 * so a block written another way is reported and not passed over.
 */
export function samplePlugins(catalogue) {
  const asked = [];
  const unread = [];
  for (const [, sample, body] of catalogue.matchAll(/^const (\w+_SAMPLE) = md\(\[$([\s\S]*?)^\]\);$/gm)) {
    const plugins = [...body.matchAll(/^ +'\s*source\s*= "([a-z0-9-]+\/[a-z0-9-]+)"',\n +'\s*version\s*= "([^"]+)"',$/gm)];
    const modules = [...body.matchAll(/^ +'\s*source\s*= "[A-Za-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+"',$/gm)];
    asked.push(...plugins.map(([, source, version]) => ({ sample, source, version })));
    const written = [...body.matchAll(/\bsource\s*=/g)].length;
    if (written !== plugins.length + modules.length) unread.push(sample);
  }
  return { asked, unread };
}

const SMOKE_PROOF = 'lab-image/smoke.sh checks its version in the built image';
const ANSIBLE_LINK = 'ln -s /opt/ansible/bin/ansible* /usr/local/bin/';
const DEBIAN_BASE = /^FROM python:[\d.]+-slim-trixie@sha256:[0-9a-f]{64} AS runner$/m;

/** The programs smoke.sh runs to check a version: `expect_version <name>`, and git and curl. */
function smokeTools(smoke) {
  const named = [...smoke.matchAll(/^\s*expect_version\s+(\S+)\s/gm)].map(([, name]) => name);
  const built = [...smoke.matchAll(/out="\$\((git|curl) --version/g)].map(([, name]) => name);
  return [...named, ...built].map((name) => [name, SMOKE_PROOF]);
}

/** The image's own `hcw-*` commands (lab-image/bin/) that smoke.sh runs on a sample. */
function smokeCommands(smoke) {
  const run = [...smoke.matchAll(/^if out="\$\(HCW_WORKSPACE=[^\n]*? (hcw-[a-z-]+) 2>&1\)"/gm)].map(([, name]) => name);
  return run.map((name) => [name, 'lab-image/smoke.sh runs it on a sample in the built image']);
}

/** Every ansible-* program is linked onto PATH beside `ansible` in one Dockerfile line. */
function linkedTools(dockerfile) {
  if (!dockerfile.includes(ANSIBLE_LINK)) return [];
  const proof = 'lab-image/Dockerfile links /opt/ansible/bin/ansible* onto PATH';
  return ['ansible-playbook', 'ansible-galaxy'].map((name) => [name, proof]);
}

/** The base image is Debian, whose core programs cannot be removed. */
function baseTools(dockerfile) {
  if (!DEBIAN_BASE.test(dockerfile)) return [];
  return ['bash', 'cat', 'ls'].map((name) => [name, 'part of the Debian base image']);
}

/**
 * The programs the lab image is known to carry, each with where that is
 * proved. A workspace runs the image's `full` target, so both of smoke.sh's
 * halves count.
 */
export function imageTools(dockerfile, smoke) {
  const proved = new Map(smokeTools(smoke));
  const linked = proved.has('ansible') ? linkedTools(dockerfile) : [];
  return new Map([...proved, ...smokeCommands(smoke), ...linked, ...baseTools(dockerfile)]);
}

/** The plug-ins the Dockerfile's mirror stage builds: `[{ source, version }]`. */
export function mirrorProviders(dockerfile, versionsEnv) {
  const pins = envPins(versionsEnv);
  const lines = dockerfile.matchAll(/source = \\"([a-z0-9-]+\/[a-z0-9-]+)\\",\s+version = \\"= \$\{(PROVIDER_[A-Z0-9_]+)\}\\"/g);
  return [...lines].map(([, source, pin]) => ({ source: source.toLowerCase(), version: pins[pin] ?? '' }));
}

/** The offline module copies: `{ 'avm-ptn-alz-management': '0.10.0', ... }`. */
export function vendoredModules(versionsEnv) {
  const found = {};
  for (const [name, value] of Object.entries(envPins(versionsEnv))) {
    const key = name.match(/^AVM_([A-Z0-9_]+)_VERSION$/);
    if (key) found[`avm-${key[1].toLowerCase().replaceAll('_', '-')}`] = value;
  }
  return found;
}

/** Every plug-in a Terraform file asks for: `[{ source, version }]`. */
export function requiredProviders(hcl) {
  const blocks = hcl.matchAll(/=\s*\{\s*source\s*=\s*"([^"]+)"\s*,?\s*version\s*=\s*"([^"]+)"\s*\}/g);
  return [...blocks].map(([, source, version]) => ({ source: source.toLowerCase(), version }));
}

/**
 * How many `source = ` lines sit inside the file's `required_providers`
 * blocks. requiredProviders reads a block only when `source` comes first and
 * `version` second; this is the count it is held to, so a block written
 * another way is reported and not passed over.
 */
export function providerSourceLines(hcl) {
  const blocks = [...hcl.matchAll(/required_providers\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
  return blocks.flatMap(([, body]) => [...body.matchAll(/\bsource\s*=/g)]).length;
}

/** The workspace template's lab map: `{ id: source }`, `''` for a lab with no source. */
export function templateSources(mainTf) {
  const map = mainTf.match(/^ {2}labs = \{$([\s\S]*?)^ {2}lab\s+= local\.labs\[/m);
  if (!map) return {};
  const rows = map[1].matchAll(/^ {4}"([a-z0-9-]+)" = \{$[\s\S]*?^ {6}source = "([^"]*)"$/gm);
  return Object.fromEntries([...rows].map(([, id, source]) => [id, source]));
}

/** The folder a lab's setup script copies in (`LAB_SOURCE="..."`), or `''`. */
export function bootSource(script) {
  return script.match(/^LAB_SOURCE="([^"]*)"$/m)?.[1] ?? '';
}

/** The files a setup script writes into the lab's own folder. */
export function bootWrites(script) {
  return [...script.matchAll(/cat > "\$TARGET\/([^"]+)"/g)].map(([, name]) => name);
}

/** Does `candidate` match `pattern`, where `*` stands for one folder name? */
function matchesPattern(pattern, candidate) {
  const parts = pattern.split('/');
  const given = candidate.split('/');
  return parts.length === given.length && parts.every((part, i) => part === '*' || part === given[i]);
}

/** Is `wanted` (a file, a folder ending in `/`, or a pattern) among `files`? */
export function contentHas(files, wanted) {
  if (wanted.endsWith('/')) return files.some((file) => file.startsWith(wanted));
  return files.some((file) => matchesPattern(wanted, file));
}

// ---------------------------------------------------------------------------
// The checks. Each takes one lab's id and needs, and what the workspace has.
// ---------------------------------------------------------------------------

/** A lab marked available must say what it needs, in the three required lists. */
export function declarationProblems(id, needs) {
  if (!needs) {
    return [`${id}: is marked available but frontend/src/data/labs/labNeeds.js has no entry for it`];
  }
  return ['tools', 'providers', 'files']
    .filter((key) => !Array.isArray(needs[key]))
    .map((key) => `${id}: its entry in labNeeds.js has no "${key}" list`);
}

export function toolProblems(id, needs, tools) {
  return needs.tools
    .filter((tool) => !tools.has(tool))
    .map((tool) => `${id}: a step runs "${tool}", which is not in the lab image's tool list`);
}

export function envProblems(id, needs, dockerfile) {
  return (needs.env ?? [])
    .filter((name) => !new RegExp(`^(ENV| ) +${name}=`, 'm').test(dockerfile))
    .map((name) => `${id}: a step reads $${name}, which lab-image/Dockerfile does not set`);
}

const MIRROR_ROOT = '/opt/terraform/mirror';

/** Is this folder one the image is known to have? */
function imageHasPath(path, dockerfile, mirror) {
  if (dockerfile.includes(path)) return true;
  const publisher = path.match(new RegExp(`^${MIRROR_ROOT}/registry\\.terraform\\.io/([a-z0-9-]+)$`))?.[1];
  if (!publisher || !dockerfile.includes(`${MIRROR_ROOT}/`)) return false;
  return mirror.some((entry) => entry.source.startsWith(`${publisher}/`));
}

export function imagePathProblems(id, needs, dockerfile, mirror) {
  return (needs.imagePaths ?? [])
    .filter((path) => !imageHasPath(path, dockerfile, mirror))
    .map((path) => `${id}: a step points at "${path}", which lab-image/Dockerfile does not create`);
}

function providerProblem(id, wanted, mirror) {
  const held = mirror.filter((entry) => entry.source === wanted.source.toLowerCase());
  if (!held.length) return `${id}: needs the plug-in ${wanted.source}, which the provider mirror does not hold`;
  const fits = held.some((entry) => satisfies(parseVersion(entry.version), wanted.version));
  if (fits) return null;
  const versions = held.map((entry) => entry.version).join(', ');
  return `${id}: needs ${wanted.source} "${wanted.version}", and the provider mirror holds only ${versions}`;
}

export function providerProblems(id, needs, mirror) {
  const missing = needs.providers.map((wanted) => providerProblem(id, wanted, mirror)).filter(Boolean);
  const present = (needs.providersAbsent ?? [])
    .filter((source) => mirror.some((entry) => entry.source === source))
    .map((source) => `${id}: a step relies on the provider mirror not holding ${source}, and it now does`);
  return [...missing, ...present];
}

function moduleProblem(id, wanted, vendored) {
  const name = wanted.source.split('/')[1];
  const version = vendored[name];
  if (!version) return `${id}: needs the module ${wanted.source}, which the lab image has no offline copy of`;
  if (satisfies(parseVersion(version), wanted.version)) return null;
  return `${id}: needs ${wanted.source} "${wanted.version}", and the lab image's offline copy is ${version}`;
}

export function moduleProblems(id, needs, vendored) {
  return (needs.modules ?? []).map((wanted) => moduleProblem(id, wanted, vendored)).filter(Boolean);
}

/**
 * `content` is the lab's folder: `{ where, files, read }`, with `files` the
 * paths inside it and `read(path)` a file's text, or null when the test did
 * not read that file.
 */
export function fileProblems(id, needs, content) {
  return needs.files
    .filter((wanted) => !contentHas(content.files, wanted))
    .map((wanted) => `${id}: a step names "${wanted}", which is not in ${content.where}`);
}

function textProblem(id, { file, text }, content) {
  const body = content.read(file);
  if (body === null) return `${id}: "${file}" was not read, so its text cannot be checked (${content.where})`;
  if (body.includes(text)) return null;
  return `${id}: a step relies on "${file}" containing ${JSON.stringify(text)}, and it does not (${content.where})`;
}

export function textProblems(id, needs, content) {
  return (needs.contains ?? []).map((wanted) => textProblem(id, wanted, content)).filter(Boolean);
}

/** Every plug-in the lab folder's own Terraform asks for must be declared. */
export function undeclaredProviderProblems(id, needs, content) {
  const declared = new Set(needs.providers.map((entry) => `${entry.source.toLowerCase()} ${entry.version}`));
  const terraform = content.files.filter((file) => file.endsWith('.tf'));
  const unread = terraform
    .filter((file) => content.read(file) === null)
    .map((file) => `${id}: "${file}" was not read, so the plug-ins it asks for cannot be checked (${content.where})`);
  const unreadable = terraform
    .filter((file) => {
      const body = content.read(file) ?? '';
      return providerSourceLines(body) !== requiredProviders(body).length;
    })
    .map((file) => `${id}: "${file}" has a required_providers entry the check cannot read; write source first, then version (${content.where})`);
  const undeclared = terraform
    .flatMap((file) => requiredProviders(content.read(file) ?? ''))
    .filter((found) => !declared.has(`${found.source} ${found.version}`))
    .map((found) => `${id}: its folder asks for ${found.source} "${found.version}", which labNeeds.js does not list`);
  return [...unread, ...unreadable, ...undeclared];
}

const firstGroup = (text, pattern) => text.match(pattern)?.[1] ?? '';
const allGroups = (text, pattern) => [...text.matchAll(pattern)].map(([, id]) => id);
const mapKeys = (text, name) =>
  allGroups(firstGroup(text, new RegExp(`export const ${name} = Object\\.freeze\\(\\{([^}]*)\\}\\);`)), /'([a-z0-9-]+)':/g);

/** The template's `lab` parameter: its option values, and the ids both its pattern and its error text name. */
function templateParameter(mainTf) {
  const block = firstGroup(mainTf, /^data "coder_parameter" "lab" \{$([\s\S]*?)^\}$/m);
  const pattern = firstGroup(block, /regex = "\^\(([^)]+)\)\$"/).split('|');
  const error = firstGroup(block, /error = "[^:"]*: ([^"]+)\."/).split(', ');
  return {
    options: allGroups(block, /^ {4}value = "([a-z0-9-]+)"$/gm),
    patternAndError: pattern.filter((id) => error.includes(id)),
  };
}

/** The ids in the generated lab list (labList.generated.json), or none when it cannot be read. */
function listedIds(labListJson) {
  try {
    return JSON.parse(labListJson).labs.map((lab) => lab.id);
  } catch {
    return [];
  }
}

/**
 * Every place that must list a lab id, the ids each one lists, and how the
 * id gets there: `typed` by hand, or `generated` from the catalogue by
 * scripts/generate-lab-list.mjs (scripts/lib/lab-list.mjs).
 */
export function labPlaces({ catalogue, labListJson, mainTf, launcher, visitor, smoke, bootScripts }) {
  const parameter = templateParameter(mainTf);
  const smokeList = firstGroup(smoke, /for lab_id in \\\n([\s\S]*?); do/);
  return [
    ['typed', 'the catalogue rows (frontend/src/data/labs/catalogue.js)', catalogueLabs(catalogue).map((lab) => lab.id)],
    ['generated', 'the generated lab list (frontend/src/data/labs/labList.generated.json)', listedIds(labListJson)],
    ['generated', "the workspace template's lab map (lab-host/coder/templates/hcw-lab/main.tf)", Object.keys(templateSources(mainTf))],
    ['generated', "the workspace template's option list (main.tf)", parameter.options],
    ['generated', "the workspace template's id pattern and its error text (main.tf)", parameter.patternAndError],
    ['generated', "the launcher's workspace map (lab-host/coder/launcher/launcher-config.js)", mapKeys(launcher, 'LAB_WORKSPACES')],
    ['generated', 'the visitor workspace map (functions/src/lib/labs/visitor-model.js)', mapKeys(visitor, 'VALID_LAB_WORKSPACES')],
    ['typed', 'the setup scripts in the image (lab-image/bootloaders/<id>.sh)', bootScripts],
    ['typed', "the image smoke test's list (lab-image/smoke.sh)", smokeList.split(/[\s\\]+/).filter(Boolean)],
  ].map(([how, place, ids]) => ({ how, place, ids }));
}

export function placeProblems(id, places) {
  return places
    .filter((entry) => !entry.ids.includes(id))
    .map((entry) => `${id}: is not listed in ${entry.place}`);
}
