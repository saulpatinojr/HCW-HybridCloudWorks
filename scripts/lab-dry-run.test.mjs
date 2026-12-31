/**
 * The lab dry run: for every lab the site lists as available, prove from
 * this repository alone that what the lab asks a learner to do can be done in
 * the workspace it opens. (A review in December 2026 found labs whose steps
 * named tools or files the lab image did not contain.)
 *
 * WHY. A lab's steps are written in the website's catalogue
 * (frontend/src/data/labs/catalogue.js). Its files and programs are
 * somewhere else: in the lab image (lab-image/) and in a folder of this
 * repository that the workspace copies in when it starts. Nothing compared
 * the two, and six of nine labs were found to name files, programs or
 * Terraform plug-ins the workspace did not have. This test is the guard.
 *
 * HOW, in two halves that meet at one list
 * (frontend/src/data/labs/labNeeds.js, what each available lab needs):
 *
 *   1. frontend/src/data/labs/labNeeds.test.js reads the steps and fails
 *      when a step runs a program or names a file that list does not have.
 *   2. This file reads the list and fails when something on it is missing
 *      from the image's tool list, from the image's offline copy of the
 *      Terraform plug-ins (the provider mirror), from its offline module
 *      copies, or from the lab's folder in this repository. It also fails
 *      when an available lab has no entry at all, and when a lab id is
 *      missing from one of the nine places that must list it.
 *
 * THE NINE PLACES. Three are typed by hand: the catalogue row, and under
 * lab-image/ the lab's setup script and one line of the image smoke test's
 * list. The other six are written from the catalogue by
 * `node scripts/generate-lab-list.mjs` (scripts/lib/lab-list.mjs), and the
 * last part of this file fails when a checked-in one is not what the
 * catalogue gives, naming that command.
 *
 * WHAT IT CANNOT SEE. It reads files; it starts nothing. Whether a program
 * really runs in the built image, whether `terraform init` really works with
 * no network, and whether a workspace really opens on the folder are proved
 * only by running the image (lab-image/smoke.sh, in the "Build and smoke" job
 * of publish-lab-image.yml) or a live lab. A workspace also copies its folder
 * from the commit its image was built from, not from the newest one, so a
 * file added today reaches learners with the next image.
 *
 * In the CI matrix this runs in the `scripts (operations)` row, whose filter
 * covers lab-image/, lab-host/, the catalogue and the needs list.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LAB_NEEDS } from '../frontend/src/data/labs/labNeeds.js';
import {
  bootSource,
  bootWrites,
  catalogueLabs,
  declarationProblems,
  envProblems,
  fileProblems,
  imagePathProblems,
  imageTools,
  labPlaces,
  mirrorProviders,
  moduleProblems,
  placeProblems,
  providerProblems,
  samplePlugins,
  templateSources,
  textProblems,
  toolProblems,
  undeclaredProviderProblems,
  vendoredModules,
} from './lib/lab-dry-run.mjs';
import { REGENERATE_COMMAND, TARGETS, generated, staleProblems } from './lib/lab-list.mjs';
import { trackedFiles } from './lib/version-pins.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8');

const catalogue = read('frontend/src/data/labs/catalogue.js');
const labListJson = read('frontend/src/data/labs/labList.generated.json');
const mainTf = read('lab-host/coder/templates/hcw-lab/main.tf');
const launcher = read('lab-host/coder/launcher/launcher-config.js');
const visitor = read('functions/src/lib/labs/visitor-model.js');
const dockerfile = read('lab-image/Dockerfile');
const versionsEnv = read('lab-image/versions.env');
const smoke = read('lab-image/smoke.sh');

/**
 * The files whose text the checks read, each named here in full so the CI
 * filter test can see it. A lab that needs another file read says so in its
 * failure message; add the path here. A file that is gone is left out, so
 * the check that needs it reports it by name.
 */
const TEXT = Object.fromEntries(
  [
    'lab-image/bootloaders/landing-zone-builder-output.sh',
    'lab-image/bootloaders/terraform-validate-walkthrough.sh',
    'lab-image/bootloaders/ansible-syntax-check-walkthrough.sh',
    'lab-image/bootloaders/kubernetes-manifest-check-walkthrough.sh',
    'lab-image/smoke/providers-only/main.tf',
    'lab-host/ansible/ansible.cfg',
    'lab-host/ansible/site.yml',
    'lab-host/ansible/requirements.yml',
    'lab-host/labs/kubernetes-manifest-check/manifests/web.yaml',
    'lab-host/labs/kubernetes-manifest-check/chart/values.yaml',
  ]
    .filter((file) => existsSync(path.join(repoRoot, file)))
    .map((file) => [file, read(file)])
);

const tracked = trackedFiles(repoRoot);
const bootDir = 'lab-image/bootloaders/';
const bootScripts = tracked
  .filter((file) => file.startsWith(bootDir) && file.endsWith('.sh'))
  .map((file) => file.slice(bootDir.length, -'.sh'.length));

const labs = catalogueLabs(catalogue);
const available = labs.filter((lab) => lab.status === 'available').map((lab) => lab.id);
/** Held back, but with its entry already written: its steps and folder are checked, its place in the image is not. */
const described = labs.filter((lab) => lab.status !== 'available' && LAB_NEEDS[lab.id]).map((lab) => lab.id);
const sources = templateSources(mainTf);
const tools = imageTools(dockerfile, smoke);
const mirror = mirrorProviders(dockerfile, versionsEnv);
const vendored = vendoredModules(versionsEnv);
const places = labPlaces({ catalogue, labListJson, mainTf, launcher, visitor, smoke, bootScripts });

/** Every file the lab list is written into, by its path, as it is checked in. */
const LISTED = {
  'frontend/src/data/labs/catalogue.js': catalogue,
  'frontend/src/data/labs/labList.generated.json': labListJson,
  'lab-host/coder/templates/hcw-lab/main.tf': mainTf,
  'lab-host/coder/launcher/launcher-config.js': launcher,
  'functions/src/lib/labs/visitor-model.js': visitor,
};
const listed = (file) => LISTED[file] ?? '';

/** A lab's folder as the workspace gets it: what git tracks under its source, or what its setup script writes. */
function labContent(id, files = tracked, texts = TEXT) {
  const script = texts[`${bootDir}${id}.sh`] ?? '';
  const source = sources[id] ?? '';
  if (source === '') {
    return { where: `what ${bootDir}${id}.sh writes`, files: bootWrites(script), read: () => null };
  }
  const prefix = `${source}/`;
  return {
    where: `${source}/ in this repository`,
    files: files.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)),
    read: (file) => texts[`${prefix}${file}`] ?? null,
  };
}

/** Every problem the dry run finds for one lab, as plain sentences. */
function dryRun(id, needs = LAB_NEEDS[id], content = labContent(id)) {
  const declared = declarationProblems(id, needs);
  if (declared.length) return declared;
  return [
    ...toolProblems(id, needs, tools),
    ...envProblems(id, needs, dockerfile),
    ...providerProblems(id, needs, mirror),
    ...moduleProblems(id, needs, vendored),
    ...imagePathProblems(id, needs, dockerfile, mirror),
    ...fileProblems(id, needs, content),
    ...textProblems(id, needs, content),
    ...undeclaredProviderProblems(id, needs, content),
  ];
}

describe('what the dry run reads', () => {
  it('finds the catalogue rows, and the four labs that are available', () => {
    expect(labs).toHaveLength(10);
    expect(available).toEqual([
      'landing-zone-builder-output',
      'terraform-validate-walkthrough',
      'ansible-syntax-check-walkthrough',
      'kubernetes-manifest-check-walkthrough',
    ]);
  });

  it('finds the image’s tool list, its provider mirror and its offline modules', () => {
    for (const tool of ['python3', 'terraform', 'ansible', 'az', 'git', 'ansible-playbook', 'ls', 'helm', 'hcw-kubeconform']) {
      expect([...tools.keys()], `the tool list has no ${tool}`).toContain(tool);
    }
    // Seven plug-in rows: azurerm twice (4.x and 5.x) and five others.
    expect(mirror.map((entry) => entry.source).sort()).toEqual([
      'azure/alz',
      'azure/azapi',
      'azure/modtm',
      'hashicorp/azurerm',
      'hashicorp/azurerm',
      'hashicorp/random',
      'hashicorp/time',
    ]);
    for (const entry of mirror) expect(entry.version, entry.source).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Object.keys(vendored)).toContain('avm-ptn-alz-management');
  });

  it('finds every place a lab id must be listed: nine of them', () => {
    expect(places).toHaveLength(9);
    for (const entry of places) expect(entry.ids.length, entry.place).toBeGreaterThanOrEqual(9);
    // Three typed by hand, six written from the catalogue.
    expect(places.filter((entry) => entry.how === 'typed').map((entry) => entry.place)).toEqual([
      'the catalogue rows (frontend/src/data/labs/catalogue.js)',
      'the setup scripts in the image (lab-image/bootloaders/<id>.sh)',
      "the image smoke test's list (lab-image/smoke.sh)",
    ]);
    expect(places.filter((entry) => entry.how === 'generated')).toHaveLength(6);
  });
});

describe('every available lab says what it needs', () => {
  it.each(available)('%s has an entry in labNeeds.js', (id) => {
    expect(declarationProblems(id, LAB_NEEDS[id])).toEqual([]);
  });

  it('lists no lab the catalogue does not have', () => {
    const known = labs.map((lab) => lab.id);
    expect(Object.keys(LAB_NEEDS).filter((id) => !known.includes(id))).toEqual([]);
  });
});

describe('every available lab can be followed in its workspace', () => {
  it.each(available)('%s: its programs, plug-ins, modules and files are there', (id) => {
    expect(dryRun(id)).toEqual([]);
  });

  it.each(available)('%s: its id is in all nine places', (id) => {
    expect(placeProblems(id, places)).toEqual([]);
  });

  it.each(available)('%s: the workspace opens the folder its setup script fills', (id) => {
    // The template decides which folder the editor opens; the setup script
    // in the image decides what is copied into it. They must name one path,
    // and it must be in a folder the CI filter for this test covers.
    const script = TEXT[`${bootDir}${id}.sh`];
    expect(script, `add ${bootDir}${id}.sh to TEXT in this file`).toBeTypeOf('string');
    expect(bootSource(script)).toBe(sources[id]);
    if (sources[id] !== '') expect(sources[id]).toMatch(/^(lab-image|lab-host)\//);
  });
});

describe('a held-back lab whose entry is already written', () => {
  it('is no lab today', () => {
    expect(described).toEqual([]);
  });

  it.each(described)('%s: its programs and files are there', (id) => {
    expect(dryRun(id)).toEqual([]);
  });
});

describe('the Kubernetes lab', () => {
  it('sends the runner the manifest its folder opens on', () => {
    const file = TEXT['lab-host/labs/kubernetes-manifest-check/manifests/web.yaml'];
    const wanted = file.split('\n').filter((line) => line && !line.startsWith('#'));
    const [, body] = catalogue.match(/^const KUBERNETES_SAMPLE = md\(\[$\n([\s\S]*?)\n^\]\);$/m);
    expect(body.split('\n').map((line) => line.slice(3, -2))).toEqual(wanted);
  });
});

/**
 * The runner samples, of every lab and not only the available ones: the
 * runner has no network, so a sample that asks for a plug-in the mirror does
 * not hold stops at `terraform init`. Four samples did until December 2026.
 */
describe('every runner sample asks only for plug-ins the provider mirror holds', () => {
  const problems = (text) =>
    samplePlugins(text).asked.flatMap(({ sample, source, version }) =>
      providerProblems(sample, { providers: [{ source, version }] }, mirror)
    );

  it('reads the plug-ins out of the samples', () => {
    const { asked, unread } = samplePlugins(catalogue);
    expect(unread).toEqual([]);
    expect(asked.map(({ sample, source }) => `${sample} ${source}`)).toEqual([
      'LANDING_ZONE_SAMPLE hashicorp/azurerm',
      'PROVIDERS_ONLY_SAMPLE hashicorp/azurerm',
      'PROVIDERS_ONLY_SAMPLE hashicorp/random',
    ]);
  });

  it('finds each one in the mirror, at a version that fits', () => {
    expect(problems(catalogue)).toEqual([]);
  });

  it('fails for a sample that asks for another plug-in, and for one it cannot read', () => {
    const line = `      source  = "hashicorp/random"',`;
    expect(catalogue.split(line)).toHaveLength(2);
    expect(problems(catalogue.replace(line, `      source  = "hashicorp/aws"',`))).toEqual([
      'PROVIDERS_ONLY_SAMPLE: needs the plug-in hashicorp/aws, which the provider mirror does not hold',
    ]);
    const versionGone = catalogue.replace(`${line}\n  '      version = "~> 3.6"',`, line);
    expect(versionGone).not.toBe(catalogue);
    expect(samplePlugins(versionGone).unread).toEqual(['PROVIDERS_ONLY_SAMPLE']);
  });
});

/**
 * The failing cases: each check is given a copy with one thing taken away
 * and must say so, naming the lab and the thing.
 */
describe('the dry run fails when something a lab needs is gone', () => {
  const tfv = 'terraform-validate-walkthrough';
  const ansible = 'ansible-syntax-check-walkthrough';
  const without = (list, gone) => list.filter((file) => file !== gone);

  it('an available lab with no entry', () => {
    expect(dryRun('a-new-lab', undefined)).toEqual([
      'a-new-lab: is marked available but frontend/src/data/labs/labNeeds.js has no entry for it',
    ]);
    expect(declarationProblems(tfv, { tools: [], files: [] })).toEqual([
      `${tfv}: its entry in labNeeds.js has no "providers" list`,
    ]);
  });

  it('a program the image does not carry', () => {
    const needs = { ...LAB_NEEDS[ansible], tools: ['ansible-playbook', 'ansible-lint'] };
    expect(dryRun(ansible, needs)).toEqual([
      `${ansible}: a step runs "ansible-lint", which is not in the lab image's tool list`,
    ]);
    // And the other way: the image loses the line that puts ansible-playbook on PATH.
    const lost = imageTools(dockerfile.replace('ln -s /opt/ansible/bin/ansible* /usr/local/bin/', ''), smoke);
    expect(toolProblems(ansible, LAB_NEEDS[ansible], lost)).toHaveLength(2);
  });

  it('a file removed from the lab’s folder', () => {
    const content = labContent(tfv, without(tracked, 'lab-image/smoke/providers-only/main.tf'));
    expect(dryRun(tfv, LAB_NEEDS[tfv], content)).toContain(
      `${tfv}: a step names "main.tf", which is not in lab-image/smoke/providers-only/ in this repository`
    );
    const playbook = labContent(ansible, without(tracked, 'lab-host/ansible/site.yml'));
    expect(dryRun(ansible, LAB_NEEDS[ansible], playbook)).toContain(
      `${ansible}: a step names "site.yml", which is not in lab-host/ansible/ in this repository`
    );
  });

  it('text a step tells the learner to change', () => {
    const file = 'lab-host/ansible/site.yml';
    const content = labContent(ansible, tracked, { ...TEXT, [file]: TEXT[file].replace('  pre_tasks:', '  tasks:') });
    expect(dryRun(ansible, LAB_NEEDS[ansible], content)).toEqual([
      `${ansible}: a step relies on "site.yml" containing "  pre_tasks:", and it does not (lab-host/ansible/ in this repository)`,
    ]);
  });

  it('a plug-in the provider mirror does not hold, or holds at the wrong version', () => {
    const wants = (provider) => ({ ...LAB_NEEDS[tfv], providers: [provider] });
    expect(providerProblems(tfv, wants({ source: 'hashicorp/google', version: '~> 6.15' }), mirror)).toEqual([
      `${tfv}: needs the plug-in hashicorp/google, which the provider mirror does not hold`,
    ]);
    const [problem] = providerProblems(tfv, wants({ source: 'hashicorp/random', version: '~> 4.0' }), mirror);
    expect(problem).toMatch(/needs hashicorp\/random "~> 4.0", and the provider mirror holds only \d/);
  });

  it('a plug-in the mirror gains that a step needs it not to have', () => {
    const grown = [...mirror, { source: 'hashicorp/aws', version: '6.0.0' }];
    expect(providerProblems(tfv, LAB_NEEDS[tfv], grown)).toEqual([
      `${tfv}: a step relies on the provider mirror not holding hashicorp/aws, and it now does`,
    ]);
  });

  it('a plug-in the lab’s own Terraform asks for that the list does not have', () => {
    const needs = { ...LAB_NEEDS[tfv], providers: LAB_NEEDS[tfv].providers.slice(0, 1) };
    expect(undeclaredProviderProblems(tfv, needs, labContent(tfv))).toEqual([
      `${tfv}: its folder asks for hashicorp/random "~> 3.6", which labNeeds.js does not list`,
    ]);
  });

  it('a plug-in block the check cannot read, written version first', () => {
    const file = 'lab-image/smoke/providers-only/main.tf';
    const turned = TEXT[file].replace(
      /( +)source  = "hashicorp\/random"\n +version = "~> 3\.6"/,
      '$1version = "~> 3.6"\n$1source  = "hashicorp/random"'
    );
    expect(turned).not.toBe(TEXT[file]);
    const content = labContent(tfv, tracked, { ...TEXT, [file]: turned });
    expect(undeclaredProviderProblems(tfv, LAB_NEEDS[tfv], content)).toEqual([
      `${tfv}: "main.tf" has a required_providers entry the check cannot read; write source first, then version (lab-image/smoke/providers-only/ in this repository)`,
    ]);
  });

  it('a module with no offline copy, a variable the image does not set, a folder it does not create', () => {
    const lz = 'landing-zone-builder-output';
    expect(moduleProblems(lz, LAB_NEEDS[lz], {})).toEqual([
      `${lz}: needs the module Azure/avm-ptn-alz-management/azurerm, which the lab image has no offline copy of`,
    ]);
    expect(envProblems(tfv, { env: ['TF_NOT_SET'] }, dockerfile)).toEqual([
      `${tfv}: a step reads $TF_NOT_SET, which lab-image/Dockerfile does not set`,
    ]);
    expect(imagePathProblems(tfv, { imagePaths: ['/opt/elsewhere'] }, dockerfile, mirror)).toEqual([
      `${tfv}: a step points at "/opt/elsewhere", which lab-image/Dockerfile does not create`,
    ]);
  });

  it('a lab id missing from one of the nine places', () => {
    const fewer = labPlaces({
      catalogue,
      labListJson,
      mainTf,
      launcher,
      visitor,
      smoke: smoke.replace(`    ${tfv} \\\n`, ''),
      bootScripts: without(bootScripts, tfv),
    });
    expect(placeProblems(tfv, fewer)).toEqual([
      `${tfv}: is not listed in the setup scripts in the image (lab-image/bootloaders/<id>.sh)`,
      `${tfv}: is not listed in the image smoke test's list (lab-image/smoke.sh)`,
    ]);
  });
});

/**
 * The six generated places. The catalogue is the one place a lab is declared;
 * the rest is written from it, and a checked-in copy that differs fails here.
 */
describe('the lab lists are written from the catalogue', () => {
  const MADE_UP = [
    '  Object.freeze({',
    "    id: 'made-up-lab',",
    "    workspaceName: 'lab-made-up',",
    "    workspaceTitle: 'Made-up lab',",
    "    workspaceSource: '',",
    "    status: 'coming',",
    '  }),',
    ']);',
  ].join('\n');
  // The made-up row goes in as the last row of the catalogue's `labs` list.
  const LIST_END = "    articleSlugs: Object.freeze([]),\n  }),\n]);";

  it('this file reads every file the script writes', () => {
    expect(TARGETS.map((target) => target.file).filter((file) => !(file in LISTED))).toEqual([]);
  });

  it('every checked-in list is what the catalogue gives', () => {
    expect(staleProblems(listed)).toEqual([]);
  });

  it('a list edited by hand fails, and the message names the one command', () => {
    const file = 'lab-host/coder/launcher/launcher-config.js';
    const edited = { ...LISTED, [file]: launcher.replace("'lab-tfv'", "'lab-tf'") };
    expect(edited[file]).not.toBe(launcher);
    expect(staleProblems((name) => edited[name] ?? '')).toEqual([
      `${file}: its lab list is not what the catalogue gives. Run: ${REGENERATE_COMMAND}`,
    ]);
  });

  it('a row changed in the catalogue makes every list stale until the command is run', () => {
    const renamed = catalogue.replace("workspaceTitle: 'Terraform validate walkthrough'", "workspaceTitle: 'Terraform validate'");
    expect(renamed).not.toBe(catalogue);
    expect(staleProblems(listed, renamed).map((line) => line.split(':')[0])).toEqual([
      'frontend/src/data/labs/labList.generated.json',
      'lab-host/coder/templates/hcw-lab/main.tf',
    ]);
    // A row the script cannot read stops it; it is never written out as a shorter list.
    const unread = catalogue.replace("    id: 'docker-sandbox-agent-walkthrough',", "    idx: 'docker-sandbox-agent-walkthrough',");
    expect(() => staleProblems(listed, unread)).toThrow('the labs list opens 10 rows and 9 of them have an id');
  });

  it('a made-up lab added to the catalogue reaches every generated place, and only the two under lab-image/ are left to type', () => {
    expect(catalogue.split(LIST_END)).toHaveLength(2);
    const grown = catalogue.replace(LIST_END, `    articleSlugs: Object.freeze([]),\n  }),\n${MADE_UP}`);
    const after = Object.fromEntries(generated(listed, grown).map((entry) => [entry.file, entry.wanted]));
    const then = labPlaces({
      catalogue: grown,
      labListJson: after['frontend/src/data/labs/labList.generated.json'],
      mainTf: after['lab-host/coder/templates/hcw-lab/main.tf'],
      launcher: after['lab-host/coder/launcher/launcher-config.js'],
      visitor: after['functions/src/lib/labs/visitor-model.js'],
      smoke,
      bootScripts,
    });
    // Before the command is run, the made-up lab is in the catalogue alone.
    const before = labPlaces({ catalogue: grown, labListJson, mainTf, launcher, visitor, smoke, bootScripts });
    expect(before.filter((entry) => entry.ids.includes('made-up-lab')).map((entry) => entry.how)).toEqual(['typed']);
    // After it, the only places left are the two the script cannot reach.
    expect(placeProblems('made-up-lab', then)).toEqual([
      'made-up-lab: is not listed in the setup scripts in the image (lab-image/bootloaders/<id>.sh)',
      "made-up-lab: is not listed in the image smoke test's list (lab-image/smoke.sh)",
    ]);
    // And no lab that was there before has moved or changed.
    for (const [index, entry] of then.entries()) {
      expect(entry.ids.filter((id) => id !== 'made-up-lab'), entry.place).toEqual(places[index].ids);
    }
  });
});
