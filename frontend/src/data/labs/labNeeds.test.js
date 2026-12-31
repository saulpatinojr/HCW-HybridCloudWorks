/**
 * The steps' half of the lab dry run. It exists because a review in December
 * 2026 found labs whose steps named tools or files the lab image did not
 * contain.
 *
 * `labNeeds.js` lists what each available lab needs from its workspace. This
 * test reads every step of every available lab and fails when a step runs a
 * program, reads a variable, names a file or folder, or asks for a Terraform
 * plug-in that the list does not have. The other half,
 * scripts/lab-dry-run.test.mjs, holds the list to the lab image and to the
 * lab's folder in this repository. Together: a step cannot name something the
 * workspace lacks without one of the two failing.
 *
 * What it reads in a step: the lines of a ```bash block (the programs and the
 * `$VARIABLES`), and every piece of inline code that looks like a file, a
 * folder or a plug-in address. A fenced block in any language but the ones in
 * FENCE_LANGUAGES fails, so commands cannot hide in one it does not read.
 *
 * What it cannot read:
 *   - a program named only in a sentence;
 *   - a command written as inline code with a space in it, such as "run
 *     `terraform fmt`": only commands in a ```bash block are read;
 *   - a file with an ending it does not know (FILE_ENDINGS below).
 */
import { describe, it, expect } from 'vitest';
import { availableLabs, labs } from './catalogue';
import { LAB_NEEDS } from './labNeeds';

/** Words the shell itself understands, so no program has to be in the image. */
const SHELL_WORDS = new Set(['cd']);

/** Always there on Linux, so no lab has to list it. */
const ALWAYS_THERE = new Set(['/dev/null']);

/** The endings that make a piece of inline code a file name. */
const FILE_ENDINGS = /\.(tf|tfvars|example|hcl|md|yml|yaml|cfg|ini|json|toml|txt|zip|sh|py|j2)$/;

/**
 * The languages a fenced block in a step may have: `bash` for commands, which
 * this test reads, and `hcl` for Terraform text the learner types into a file.
 * Anything else (`sh`, `shell`, `console`, a fence with no language) is refused,
 * because its commands would not be read.
 */
const FENCE_LANGUAGES = new Set(['bash', 'hcl']);

/** The language of every fenced block, `''` for a fence with none. */
function fenceLanguages(text) {
  const fences = text.split('\n').filter((line) => line.trimStart().startsWith('```'));
  return fences.filter((_, index) => index % 2 === 0).map((line) => line.trim().slice(3));
}

const refusedFences = (lab) =>
  fenceLanguages(stepText(lab)).filter((language) => !FENCE_LANGUAGES.has(language));

const stepText = (lab) => lab.steps.map((entry) => entry.body).join('\n');

/** The command lines of every ```bash block. */
function bashLines(text) {
  return [...text.matchAll(/```bash\n([\s\S]*?)\n```/g)].flatMap(([, block]) => block.split('\n'));
}

/** The program each part of a command line runs, past any `NAME=value` in front. */
function programs(line) {
  return line
    .split(/&&|\|\||[|;]/)
    .map((part) => part.trim().split(/\s+/))
    .map((words) => words.find((word) => !/^[A-Z_][A-Z0-9_]*=/.test(word)))
    .filter(Boolean);
}

const stepPrograms = (lab) => [
  ...new Set(
    bashLines(stepText(lab))
      .flatMap(programs)
      .filter((program) => !SHELL_WORDS.has(program))
  ),
];

/** `$NAME` and `NAME=` in the bash blocks. */
const stepVariables = (lab) => [
  ...new Set(
    bashLines(stepText(lab)).flatMap((line) =>
      [...line.matchAll(/\$\{?([A-Z_][A-Z0-9_]*)|(?:^|\s)([A-Z_][A-Z0-9_]*)=/g)].map(
        ([, read, set]) => read ?? set
      )
    )
  ),
];

/** Inline code and bash words that are one unbroken token. */
function tokens(text) {
  const inline = [...text.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\s]+)`/g)].map(
    ([, token]) => token
  );
  const words = bashLines(text).flatMap((line) => line.split(/\s+/));
  return [...new Set([...inline, ...words])];
}

/** Does this token name a file, a folder, or something written like a path? */
function looksLikePath(token) {
  if (!/^[\w.*/-]+$/.test(token) || /^\.\w+$/.test(token) || /^-/.test(token)) return false;
  return token.includes('/') || FILE_ENDINGS.test(token);
}

/**
 * Is a step's token covered by a listed path? The same path covers it. A
 * listed path that ends with it covers it only when the token is itself a
 * path (`meta/argument_specs.yml`): a bare file name (`main.yml`) says nothing
 * about which folder, so it must be listed as written.
 */
const covers = (listed, token) =>
  listed === token || (token.includes('/') && listed.endsWith(`/${token}`));

function uncoveredPaths(lab, needs) {
  const listed = [
    ...needs.files,
    ...(needs.made ?? []),
    ...(needs.imagePaths ?? []),
    ...needs.providers.map((entry) => entry.source),
    ...(needs.providersAbsent ?? []),
  ];
  return tokens(stepText(lab))
    .filter(looksLikePath)
    .filter((token) => !ALWAYS_THERE.has(token))
    .filter((token) => !listed.some((entry) => covers(entry, token)));
}

/** The Terraform sample a lab sends the runner, or `''` for another kind of lab. */
const terraformSample = (lab) =>
  lab.validation.jobType === 'terraform-validate' ? lab.validation.samplePayload : '';

/**
 * How many `source = ` lines the sample has. Each must be read as a plug-in
 * or a module below; one written another way (version first, a third
 * argument) would otherwise be passed over without a word.
 */
const sourceLines = (sample) => [...sample.matchAll(/^\s*source\s*=/gm)].length;

/** The plug-ins and modules a lab's Terraform sample asks for. */
function sampleSources(lab, pattern) {
  return [...terraformSample(lab).matchAll(pattern)].map(([, source, version]) => ({
    source,
    version,
  }));
}
const PROVIDER_BLOCK = /source\s*=\s*"([a-z0-9-]+\/[a-z0-9-]+)"\s*version\s*=\s*"([^"]+)"/g;
const MODULE_BLOCK =
  /source\s*=\s*"([A-Za-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+)"\s*version\s*=\s*"([^"]+)"/g;

/** Every lab with an entry: the available ones, and a held-back one whose entry is already written. */
const describedLabs = labs.filter((lab) => LAB_NEEDS[lab.id]);

describe('what each lab needs', () => {
  it('is written down for every available lab, and for no lab the catalogue lacks', () => {
    for (const lab of availableLabs) {
      expect(LAB_NEEDS, `${lab.id} is available but has no entry in labNeeds.js`).toHaveProperty(
        lab.id
      );
    }
    const known = labs.map((lab) => lab.id);
    expect(Object.keys(LAB_NEEDS).filter((id) => !known.includes(id))).toEqual([]);
  });

  it.each(describedLabs.map((lab) => [lab.id, lab]))(
    '%s lists its tools, plug-ins and files',
    (id) => {
      const needs = LAB_NEEDS[id];
      for (const key of ['tools', 'providers', 'files']) {
        expect(Array.isArray(needs[key]), `${id} has no "${key}" list`).toBe(true);
      }
      expect(needs.tools.length, `${id} lists no tool`).toBeGreaterThan(0);
      expect(Object.isFrozen(needs)).toBe(true);
    }
  );
});

describe('the steps name nothing the list does not have', () => {
  const rows = describedLabs.map((lab) => [lab.id, lab, LAB_NEEDS[lab.id]]);

  it('reads commands, files and variables out of the steps at all', () => {
    // A guard on the reader itself: if it found nothing, every check below would pass.
    const lab = availableLabs.find((entry) => entry.id === 'terraform-validate-walkthrough');
    expect(stepPrograms(lab).sort()).toEqual(['cat', 'ls', 'terraform']);
    expect(stepVariables(lab)).toEqual(['TF_CLI_CONFIG_FILE']);
    expect(tokens(stepText(lab)).filter(looksLikePath)).toContain('main.tf');
  });

  it.each(rows)('%s runs exactly the programs it lists', (id, lab, needs) => {
    expect(stepPrograms(lab).sort(), `${id}: programs in its bash blocks`).toEqual(
      [...needs.tools].sort()
    );
  });

  it.each(rows)('%s reads only the variables it lists', (id, lab, needs) => {
    expect(stepVariables(lab).sort(), `${id}: variables in its bash blocks`).toEqual(
      [...(needs.env ?? [])].sort()
    );
  });

  it.each(rows)('%s writes its commands in a block this test reads', (id, lab) => {
    expect(refusedFences(lab), `${id}: fenced blocks in a language that is not read`).toEqual([]);
  });

  it.each(rows)('%s names only files, folders and plug-ins it lists', (id, lab, needs) => {
    expect(uncoveredPaths(lab, needs), `${id}: named in a step, missing from labNeeds.js`).toEqual(
      []
    );
  });

  it.each(rows)('%s sends the lab runner a sample whose plug-ins it lists', (id, lab, needs) => {
    expect(sampleSources(lab, PROVIDER_BLOCK), `${id}: plug-ins in its sample`).toEqual(
      needs.providers.map(({ source, version }) => ({ source, version }))
    );
    expect(sampleSources(lab, MODULE_BLOCK), `${id}: modules in its sample`).toEqual(
      (needs.modules ?? []).map(({ source, version }) => ({ source, version }))
    );
    const read =
      sampleSources(lab, PROVIDER_BLOCK).length + sampleSources(lab, MODULE_BLOCK).length;
    expect(sourceLines(terraformSample(lab)), `${id}: source lines in its sample`).toBe(read);
  });
});

describe('the reader fails when a step names something new', () => {
  const lab = availableLabs.find((entry) => entry.id === 'ansible-syntax-check-walkthrough');
  const needs = LAB_NEEDS[lab.id];
  const withStep = (body) => ({ ...lab, steps: [...lab.steps, { title: 'Extra', body }] });

  it('a program', () => {
    const changed = withStep('```bash\nansible-lint && unzip x.zip\n```');
    expect(stepPrograms(changed)).toEqual(expect.arrayContaining(['ansible-lint', 'unzip']));
  });

  it('a file, a folder and a plug-in address', () => {
    const changed = withStep(
      'Open `playbooks/deploy.yml`, then `group_vars/`, then `hashicorp/aws`.'
    );
    expect(uncoveredPaths(changed, needs)).toEqual([
      'playbooks/deploy.yml',
      'group_vars/',
      'hashicorp/aws',
    ]);
  });

  it('a command in a block that is not bash', () => {
    const changed = withStep('```sh\nansible-lint site.yml\n```');
    // The program is not seen, which is the hole; the fence is what fails.
    expect(stepPrograms(changed)).not.toContain('ansible-lint');
    expect(refusedFences(changed)).toEqual(['sh']);
    expect(refusedFences(withStep('```\nunzip x.zip\n```'))).toEqual(['']);
    expect(refusedFences(withStep('```console\n$ ls\n```'))).toEqual(['console']);
  });

  it('a bare file name that exists only in a deeper folder', () => {
    // `roles/*/tasks/main.yml` is listed; "open `main.yml`" does not say where.
    expect(uncoveredPaths(withStep('Open `main.yml`.'), needs)).toEqual(['main.yml']);
    expect(uncoveredPaths(withStep('Open `tasks/main.yml`.'), needs)).toEqual([]);
  });

  it('a plug-in block written version first', () => {
    const sample = [
      'terraform {',
      '  required_providers {',
      '    aws = {',
      '      version = "~> 6.0"',
      '      source  = "hashicorp/aws"',
      '    }',
      '  }',
      '}',
    ].join('\n');
    const changed = {
      ...lab,
      validation: { jobType: 'terraform-validate', samplePayload: sample },
    };
    expect(sampleSources(changed, PROVIDER_BLOCK)).toEqual([]);
    expect(sourceLines(terraformSample(changed))).toBe(1);
  });

  it('a file taken off the list', () => {
    const fewer = { ...needs, files: needs.files.filter((file) => file !== 'site.yml') };
    expect(uncoveredPaths(lab, fewer)).toEqual(['site.yml']);
  });
});
